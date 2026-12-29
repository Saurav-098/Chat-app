const express = require("express");
const http = require("http");
const { Server } = require("socket.io");
const { formatMessageForClient } = require("../utils/messageFormatter");
const { revealMessageCore } = require("../utils/vanishService");

const app = express();

const defaultAllowedOrigins = [
  "http://localhost:5173",
  "https://chat-app-3fnl.onrender.com",
  "https://localhost",
  "http://localhost",
  "capacitor://localhost",
];
const envOrigins = (process.env.CLIENT_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);
const allowedOrigins = [...new Set([...defaultAllowedOrigins, ...envOrigins])];

const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

const userSocketMap = {};
// userId -> shared session object { callerId, calleeId, callType, offer, callerInfo, answeredAt, logged }
const activeCallSessions = {};

const getReciverSocketId = (reciver) => {
  return userSocketMap[reciver?.toString()];
};

const getPendingCallForUser = (userId) => {
  if (!userId) return null;
  const session = activeCallSessions[userId.toString()];
  if (
    !session ||
    session.logged ||
    session.answeredAt ||
    session.calleeId?.toString() !== userId.toString()
  ) {
    return null;
  }
  return {
    callerId: session.callerId?.toString(),
    callerInfo: session.callerInfo || null,
    callType: session.callType === "audio" ? "audio" : "video",
  };
};

// Emits to ALL active tabs/sockets of a user via their Socket.IO user room
const emitToUser = (targetUserId, event, payload) => {
  if (!targetUserId) return;
  io.to(targetUserId.toString()).emit(event, payload);
};

function clearCallSession(session) {
  if (!session) return;
  const caller = session.callerId?.toString();
  const callee = session.calleeId?.toString();
  if (caller && activeCallSessions[caller] === session) {
    delete activeCallSessions[caller];
  }
  if (callee && activeCallSessions[callee] === session) {
    delete activeCallSessions[callee];
  }
}

async function saveAndEmitCallLog({ callerId, calleeId, callType, status, duration = 0 }) {
  try {
    const conversationModel = require("../models/conversation.model");
    const messageModel = require("../models/message.model");

    const normalizedType = callType === "audio" ? "audio" : "video";
    const label = normalizedType === "video" ? "Video call" : "Audio call";
    const summaryText =
      status === "declined"
        ? `Declined ${label.toLowerCase()}`
        : status === "missed"
        ? `Missed ${label.toLowerCase()}`
        : label;

    const callMessage = await messageModel.create({
      sender: callerId,
      reciver: calleeId,
      message: summaryText,
      messageType: "call",
      callInfo: {
        callType: normalizedType,
        status,
        duration,
      },
    });

    let conversation = await conversationModel.findOne({
      partcipants: { $all: [callerId, calleeId] },
    });

    if (!conversation) {
      conversation = await conversationModel.create({
        partcipants: [callerId, calleeId],
        messages: [callMessage._id],
      });
    } else {
      conversation.messages.push(callMessage._id);
      await conversation.save();
    }

    emitToUser(callerId, "newMessage", formatMessageForClient(callMessage, callerId));
    emitToUser(
      calleeId,
      "newMessage",
      formatMessageForClient(callMessage, calleeId)
    );
  } catch (err) {
    console.log("Save call log error:", err.message);
  }
}

async function finalizeSession(session, forcedStatus) {
  if (!session || session.logged) return;
  session.logged = true;
  clearCallSession(session);

  let status = forcedStatus;
  let duration = 0;

  if (!status) {
    if (session.answeredAt) {
      status = "completed";
      duration = Math.max(1, Math.round((Date.now() - session.answeredAt) / 1000));
    } else {
      status = "missed";
    }
  }

  await saveAndEmitCallLog({
    callerId: session.callerId,
    calleeId: session.calleeId,
    callType: session.callType,
    status,
    duration,
  });
}

async function notifyAdminsOfLocationUpdate() {
  try {
    const userModel = require("../models/user.model");
    const admins = await userModel.find({ role: "admin" }).select("_id");
    admins.forEach((admin) => {
      const adminSocketId = getReciverSocketId(admin._id);
      if (adminSocketId) {
        io.to(adminSocketId).emit("admin:locationUpdated");
      }
    });
  } catch (err) {
    console.log("Notify admin location error:", err.message);
  }
}

async function clearUserLiveLocation(userId, onlyIfWeb = false) {
  try {
    const userModel = require("../models/user.model");
    const filter = onlyIfWeb
      ? { _id: userId, "locationSharing.mode": { $ne: "background" } }
      : { _id: userId };

    const result = await userModel.findOneAndUpdate(filter, {
      $set: {
        "locationSharing.enabled": false,
        "locationSharing.lat": null,
        "locationSharing.lng": null,
        "locationSharing.accuracy": null,
        "locationSharing.mode": "web",
        "locationSharing.updatedAt": null,
      },
    });
    if (result) {
      await notifyAdminsOfLocationUpdate();
    }
  } catch (err) {
    console.log("Clear location error:", err.message);
  }
}

async function emitOnlineFriendsForUser(userId) {
  const socketId = getReciverSocketId(userId);
  if (!socketId) return;

  try {
    const userModel = require("../models/user.model");
    const user = await userModel.findById(userId).select("friends");
    const onlineFriends = (user?.friends || [])
      .map((id) => id.toString())
      .filter((friendId) => Boolean(userSocketMap[friendId]));

    io.to(socketId).emit("getOnlineUsers", onlineFriends);
  } catch (err) {
    console.log("Socket online friends error:", err.message);
  }
}

async function notifyFriendsOfPresence(userId) {
  try {
    const userModel = require("../models/user.model");
    const user = await userModel.findById(userId).select("friends");
    const friendIds = (user?.friends || []).map((id) => id.toString());

    await Promise.all(
      friendIds
        .filter((friendId) => Boolean(userSocketMap[friendId]))
        .map((friendId) => emitOnlineFriendsForUser(friendId))
    );
  } catch (err) {
    console.log("Socket presence notify error:", err.message);
  }
}

async function markPendingMessagesDelivered(userId) {
  try {
    const messageModel = require("../models/message.model");
    const undelivered = await messageModel
      .find({ reciver: userId, status: "sent" })
      .select("_id sender");

    if (undelivered.length === 0) return;

    const senderIds = [...new Set(undelivered.map((m) => m.sender.toString()))];

    await messageModel.updateMany(
      { _id: { $in: undelivered.map((m) => m._id) } },
      { $set: { status: "delivered" } }
    );

    senderIds.forEach((senderId) => {
      const senderSocketId = getReciverSocketId(senderId);
      if (senderSocketId) {
        io.to(senderSocketId).emit("messagesDelivered", {
          by: userId.toString(),
        });
      }
    });
  } catch (err) {
    console.log("Mark delivered error:", err.message);
  }
}

io.on("connection", async (socket) => {
  const userId = socket.handshake.query.userId;

  if (userId && userId !== "undefined") {
    const uid = userId.toString();
    socket.join(uid);
    userSocketMap[uid] = socket.id;
    await markPendingMessagesDelivered(uid);
    await emitOnlineFriendsForUser(uid);
    await notifyFriendsOfPresence(uid);

    // If someone is currently "Calling..." this user while they were offline, ring now!
    const pendingSession = activeCallSessions[userId];
    if (
      pendingSession &&
      !pendingSession.logged &&
      !pendingSession.answeredAt &&
      pendingSession.calleeId?.toString() === userId.toString()
    ) {
      socket.emit("call:incoming", {
        from: pendingSession.callerId,
        fromUser: pendingSession.callerInfo,
        offer: pendingSession.offer,
        callType: pendingSession.callType,
      });

      const callerSocketId = getReciverSocketId(pendingSession.callerId);
      if (callerSocketId) {
        io.to(callerSocketId).emit("call:status", { status: "ringing" });
      }
    }
  }

  // ===== Opt-In Live Location Sharing (Visible only to Admin while user actively shares) =====
  socket.on("location:update", async ({ lat, lng, accuracy, mode }) => {
    if (!userId || userId === "undefined") return;
    if (
      typeof lat !== "number" ||
      typeof lng !== "number" ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return;
    }

    try {
      const userModel = require("../models/user.model");
      await userModel.findByIdAndUpdate(userId, {
        $set: {
          "locationSharing.enabled": true,
          "locationSharing.lat": lat,
          "locationSharing.lng": lng,
          "locationSharing.accuracy":
            typeof accuracy === "number" && Number.isFinite(accuracy)
              ? Math.round(accuracy)
              : null,
          "locationSharing.mode": mode === "background" ? "background" : "web",
          "locationSharing.updatedAt": new Date(),
        },
      });
      await notifyAdminsOfLocationUpdate();
    } catch (err) {
      console.log("location:update error:", err.message);
    }
  });

  socket.on("location:stop", async () => {
    if (!userId || userId === "undefined") return;
    await clearUserLiveLocation(userId);
  });

  // ===== Instant Tap-to-Reveal "." over WebSocket (<10ms) =====
  socket.on("message:reveal", async ({ messageId }, ack) => {
    if (!userId || userId === "undefined" || !messageId) {
      ack?.({ ok: false, error: "Invalid request" });
      return;
    }

    try {
      const result = await revealMessageCore({
        messageId,
        userId,
        emitToUser,
      });

      if (result.status === 200) {
        ack?.({ ok: true, data: result.data });
      } else {
        ack?.({
          ok: false,
          status: result.status,
          expired: Boolean(result.expired),
          error: result.error,
        });
      }
    } catch (err) {
      ack?.({ ok: false, error: err.message });
    }
  });

  // ===== Live Typing Indicator =====
  socket.on("typing:start", ({ to }) => {
    if (!userId || userId === "undefined" || !to) return;
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("typing:start", { from: userId });
    }
  });

  socket.on("typing:stop", ({ to }) => {
    if (!userId || userId === "undefined" || !to) return;
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("typing:stop", { from: userId });
    }
  });

  // ===== 2-Player Live Metro Chase Game Signaling =====
  socket.on("game:invite", async ({ to, ...payload }) => {
    if (!userId || userId === "undefined" || !to) return;
    try {
      const userModel = require("../models/user.model");
      const sender = await userModel
        .findById(userId)
        .select("_id name username image friends")
        .lean();
      if (!sender) return;
      const isFriend = (sender.friends || []).some(
        (id) => id.toString() === to.toString()
      );
      if (!isFriend) return;

      emitToUser(to, "game:invite", {
        from: userId,
        fromUser: {
          _id: sender._id,
          name: sender.name,
          username: sender.username,
          image: sender.image,
        },
        ...payload,
      });
    } catch (err) {
      console.log("game:invite error:", err.message);
    }
  });

  ["game:accept", "game:decline", "game:avatar", "game:sync", "game:action", "game:leave"].forEach(
    (eventName) => {
      socket.on(eventName, ({ to, ...payload }) => {
        if (!userId || userId === "undefined" || !to) return;
        emitToUser(to, eventName, { from: userId, ...payload });
      });
    }
  );

  // ===== WebRTC Video / Audio Call Signaling + Call History =====
  socket.on("call:offer", async ({ to, offer, callType }) => {
    if (!userId || userId === "undefined" || !to || !offer) return;

    const normalizedType = callType === "audio" ? "audio" : "video";

    try {
      const userModel = require("../models/user.model");
      const caller = await userModel
        .findById(userId)
        .select("_id name username image friends");

      if (!caller) return;

      // Enforce mutual friend privacy rule on calls
      const isFriend = caller.friends.some((id) => id.toString() === to.toString());
      if (!isFriend) {
        socket.emit("call:unavailable", {
          reason: "Both users must exchange friend codes before calling.",
        });
        return;
      }

      if (activeCallSessions[to]) {
        socket.emit("call:busy", { from: to });
        await saveAndEmitCallLog({
          callerId: userId,
          calleeId: to,
          callType: normalizedType,
          status: "missed",
        });
        return;
      }

      const callerInfo = {
        _id: caller._id,
        name: caller.name,
        username: caller.username,
        image: caller.image,
      };

      const session = {
        callerId: userId,
        calleeId: to,
        callType: normalizedType,
        offer,
        callerInfo,
        answeredAt: null,
        logged: false,
      };
      activeCallSessions[userId] = session;
      activeCallSessions[to] = session;

      const targetSocketId = getReciverSocketId(to);
      if (!targetSocketId) {
        // WhatsApp-style: if friend's network is off, keep showing "Calling..." instead of dropping immediately
        socket.emit("call:status", { status: "calling" });
        return;
      }

      socket.emit("call:status", { status: "ringing" });
      io.to(targetSocketId).emit("call:incoming", {
        from: userId,
        fromUser: callerInfo,
        offer,
        callType: normalizedType,
      });
    } catch (err) {
      console.log("call:offer error:", err.message);
      socket.emit("call:unavailable", { reason: "Could not start call." });
    }
  });

  socket.on("call:answer", ({ to, answer }) => {
    if (!to || !answer) return;
    const session = activeCallSessions[userId] || activeCallSessions[to];
    if (session && !session.answeredAt) {
      session.answeredAt = Date.now();
    }

    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("call:answered", {
        from: userId,
        answer,
      });
    }
  });

  socket.on("call:ice-candidate", ({ to, candidate }) => {
    if (!to || !candidate) return;
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("call:ice-candidate", {
        from: userId,
        candidate,
      });
    }
  });

  socket.on("call:reject", async ({ to }) => {
    const session = activeCallSessions[userId] || activeCallSessions[to];
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("call:rejected", { from: userId });
    }
    if (session) {
      await finalizeSession(session, "declined");
    }
  });

  socket.on("call:busy", async ({ to }) => {
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("call:busy", { from: userId });
    }
  });

  socket.on("call:end", async ({ to }) => {
    const session = activeCallSessions[userId] || activeCallSessions[to];
    const targetSocketId = getReciverSocketId(to);
    if (targetSocketId) {
      io.to(targetSocketId).emit("call:ended", { from: userId });
    }
    if (session) {
      await finalizeSession(session);
    }
  });

  socket.on("disconnect", async () => {
    if (userId && userId !== "undefined") {
      const uid = userId.toString();
      const remainingSockets = io.sockets.adapter.rooms.get(uid);
      const stillConnected = remainingSockets && remainingSockets.size > 0;

      if (!stillConnected) {
        const session = activeCallSessions[uid];
        if (session) {
          const peerId =
            session.callerId?.toString() === uid
              ? session.calleeId
              : session.callerId;
          emitToUser(peerId, "call:ended", { from: uid });
          await finalizeSession(session);
        }

        if (userSocketMap[uid] === socket.id) {
          delete userSocketMap[uid];
        } else {
          delete userSocketMap[uid];
        }
        // Clear web-only live location only when last tab closes
        await clearUserLiveLocation(uid, true);
        await notifyFriendsOfPresence(uid);
      } else if (userSocketMap[uid] === socket.id) {
        const firstRemaining = Array.from(remainingSockets)[0];
        if (firstRemaining) userSocketMap[uid] = firstRemaining;
      }
    }
  });
});

module.exports = {
  app,
  server,
  io,
  allowedOrigins,
  getReciverSocketId,
  getPendingCallForUser,
  emitToUser,
  emitOnlineFriendsForUser,
  notifyAdminsOfLocationUpdate,
};
