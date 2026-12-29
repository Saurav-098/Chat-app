const userModel = require("../models/user.model");
const messageModel = require("../models/message.model");
const uploadOnCloudinary = require("../service/storage.service");
const { setAuthCookie } = require("./auth.controller");
const {
  ensureFriendCode,
  generateUniqueFriendCode,
  normalizeFriendCode,
} = require("../utils/friendCode");
const {
  io,
  getReciverSocketId,
  emitOnlineFriendsForUser,
  notifyAdminsOfLocationUpdate,
} = require("../socket/socket");

async function getCurrentUser(req, res) {
  try {
    const user = await userModel
      .findById(req.userId)
      .select("-password");

    if (!user) {
      return res.status(404).json({ message: "User not found" });
    }

    await ensureFriendCode(user, userModel);
    // Silently extend session so active users never have to log in repeatedly
    const token = setAuthCookie(req, res, user._id);

    return res.status(200).json({
      message: "User retrieved successfully",
      token,
      user,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Current user error: ${error.message}`,
    });
  }
}

async function editProfile(req, res) {
  try {
    const { name } = req.body;
    let image = req.user.image;

    if (req.file) {
      image = await uploadOnCloudinary(req.file.path);
    }

    const user = await userModel
      .findByIdAndUpdate(
        req.user._id,
        {
          name,
          image,
        },
        {
          new: true,
        }
      )
      .select("-password");

    if (!user) {
      return res.status(404).json({
        message: "User not found",
      });
    }

    return res.status(200).json({
      message: "Profile updated successfully",
      user,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Profile error: ${error.message}`,
    });
  }
}

function buildPreviewText(msg, viewerId) {
  if (!msg) return "";
  if (msg.isDeletedForEveryone) return "Message deleted";
  if (viewerId && String(msg.reciver) === String(viewerId) && !msg.isRevealed) {
    return ".";
  }
  if (msg.messageType === "call") return msg.message || "Call";
  if (msg.messageType === "audio" || msg.audio) return "Voice note";
  if (msg.message) return msg.message;
  if (msg.image) return "Photo";
  return "";
}

// Sidebar default: ONLY mutually connected friends + lastMessage + unreadCount (sorted latest first)
async function getOtherUser(req, res) {
  try {
    const meId = req.userId;
    const now = new Date();
    const currentUser = await userModel
      .findById(meId)
      .select("friends")
      .populate("friends", "_id name username image")
      .lean();

    if (!currentUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const notExpiredFilter = {
      $or: [{ expiresAt: null }, { expiresAt: { $gt: now } }],
    };

    const friends = await Promise.all(
      (currentUser.friends || []).map(async (friend) => {
        const [lastMsg, unreadCount] = await Promise.all([
          messageModel
            .findOne({
              $and: [
                {
                  $or: [
                    { sender: meId, reciver: friend._id },
                    { sender: friend._id, reciver: meId },
                  ],
                },
                { deletedFor: { $ne: meId } },
                notExpiredFilter,
              ],
            })
            .sort({ createdAt: -1 })
            .select(
              "sender reciver message image audio messageType isDeletedForEveryone isRevealed createdAt"
            )
            .lean(),
          messageModel.countDocuments({
            sender: friend._id,
            reciver: meId,
            isRevealed: { $ne: true },
            deletedFor: { $ne: meId },
            ...notExpiredFilter,
          }),
        ]);

        return {
          _id: friend._id,
          name: friend.name,
          username: friend.username,
          image: friend.image,
          isFriend: true,
          lastMessage: buildPreviewText(lastMsg, meId),
          lastMessageAt: lastMsg?.createdAt || null,
          unreadCount,
        };
      })
    );

    friends.sort((a, b) => {
      const timeA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
      const timeB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
      return timeB - timeA;
    });

    return res.status(200).json(friends);
  } catch (error) {
    return res.status(500).json({
      message: `get friends error ${error.message}`,
    });
  }
}

// Search: friends show full info; strangers show ONLY username (locked)
async function search(req, res) {
  try {
    const { query } = req.query;
    if (!query || !query.trim()) {
      return res.status(400).json({
        message: "query is required",
      });
    }

    const currentUser = await userModel
      .findById(req.userId)
      .select("friends friendRequestsSent friendRequestsReceived");

    const friendIds = new Set(
      (currentUser?.friends || []).map((id) => id.toString())
    );
    const sentIds = new Set(
      (currentUser?.friendRequestsSent || []).map((id) => id.toString())
    );
    const receivedIds = new Set(
      (currentUser?.friendRequestsReceived || []).map((id) => id.toString())
    );

    const safeQuery = query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

    const users = await userModel
      .find({
        _id: { $ne: req.userId },
        $or: [
          { username: { $regex: safeQuery, $options: "i" } },
          {
            _id: { $in: Array.from(friendIds) },
            name: { $regex: safeQuery, $options: "i" },
          },
        ],
      })
      .select("_id name username image")
      .limit(20);

    const results = users.map((u) => {
      const id = u._id.toString();
      const isFriend = friendIds.has(id);

      if (isFriend) {
        return {
          _id: u._id,
          username: u.username,
          name: u.name,
          image: u.image,
          isFriend: true,
        };
      }

      // Strangers stay locked: no photo, no real name, no email, no friendCode
      return {
        _id: u._id,
        username: u.username,
        isFriend: false,
        hasPendingFromMe: sentIds.has(id),
        hasPendingFromThem: receivedIds.has(id),
      };
    });

    return res.status(200).json(results);
  } catch (error) {
    return res.status(500).json({
      message: `Search users error: ${error.message}`,
    });
  }
}

// Get my friendCode + pending sent & received requests (never exposes strangers' friendCode)
async function getFriendStatus(req, res) {
  try {
    const currentUser = await userModel
      .findById(req.userId)
      .select("friendCode friends friendRequestsSent friendRequestsReceived")
      .populate("friendRequestsSent", "_id username")
      .populate("friendRequestsReceived", "_id username");

    if (!currentUser) {
      return res.status(404).json({ message: "User not found" });
    }

    await ensureFriendCode(currentUser, userModel);

    return res.status(200).json({
      friendCode: currentUser.friendCode,
      friendsCount: currentUser.friends.length,
      sentRequests: currentUser.friendRequestsSent.map((u) => ({
        _id: u._id,
        username: u.username,
      })),
      receivedRequests: currentUser.friendRequestsReceived.map((u) => ({
        _id: u._id,
        username: u.username,
      })),
    });
  } catch (error) {
    return res.status(500).json({
      message: `Friend status error: ${error.message}`,
    });
  }
}

// Regenerate my own friend code (invalidates old shared code)
async function regenerateFriendCode(req, res) {
  try {
    const currentUser = await userModel.findById(req.userId);
    if (!currentUser) {
      return res.status(404).json({ message: "User not found" });
    }

    currentUser.friendCode = await generateUniqueFriendCode(userModel);
    await currentUser.save();

    return res.status(200).json({
      message: "Friend code regenerated",
      friendCode: currentUser.friendCode,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Regenerate code error: ${error.message}`,
    });
  }
}

// Mutual code exchange:
// - If A enters B's code first -> request stays pending until B enters A's code
// - Once B ALSO enters A's code -> BOTH become friends immediately & unlock chat!
async function connectByFriendCode(req, res) {
  try {
    const { code } = req.body;
    const normalized = normalizeFriendCode(code);

    if (!normalized || !/^SK-[A-Z0-9]{6}$/.test(normalized)) {
      return res.status(400).json({
        message: "Enter a valid friend code (example: SK-7K9M2X)",
      });
    }

    const me = await userModel.findById(req.userId);
    if (!me) {
      return res.status(404).json({ message: "User not found" });
    }

    await ensureFriendCode(me, userModel);

    if (me.friendCode === normalized) {
      return res.status(400).json({
        message: "You cannot enter your own friend code",
      });
    }

    const target = await userModel.findOne({ friendCode: normalized });
    if (!target) {
      return res.status(404).json({
        message: "No user found with this friend code",
      });
    }

    const meId = me._id.toString();
    const targetId = target._id.toString();

    const alreadyFriends = me.friends.some((id) => id.toString() === targetId);
    if (alreadyFriends) {
      return res.status(400).json({
        message: `You are already connected with @${target.username}`,
      });
    }

    const targetAlreadyEnteredMyCode = me.friendRequestsReceived.some(
      (id) => id.toString() === targetId
    );

    if (targetAlreadyEnteredMyCode) {
      // Mutual match! Unlock both sides
      await userModel.findByIdAndUpdate(me._id, {
        $addToSet: { friends: target._id },
        $pull: {
          friendRequestsSent: target._id,
          friendRequestsReceived: target._id,
        },
      });

      await userModel.findByIdAndUpdate(target._id, {
        $addToSet: { friends: me._id },
        $pull: {
          friendRequestsSent: me._id,
          friendRequestsReceived: me._id,
        },
      });

      const mySocketId = getReciverSocketId(meId);
      const targetSocketId = getReciverSocketId(targetId);

      if (mySocketId) {
        io.to(mySocketId).emit("friendConnected", {
          _id: target._id,
          username: target.username,
          name: target.name,
          image: target.image,
          isFriend: true,
        });
      }

      if (targetSocketId) {
        io.to(targetSocketId).emit("friendConnected", {
          _id: me._id,
          username: me.username,
          name: me.name,
          image: me.image,
          isFriend: true,
        });
      }

      await emitOnlineFriendsForUser(meId);
      await emitOnlineFriendsForUser(targetId);

      return res.status(200).json({
        status: "connected",
        message: `Connected! You and @${target.username} can now chat.`,
        friend: {
          _id: target._id,
          username: target.username,
          name: target.name,
          image: target.image,
          isFriend: true,
        },
      });
    }

    const alreadySent = me.friendRequestsSent.some(
      (id) => id.toString() === targetId
    );
    if (alreadySent) {
      return res.status(200).json({
        status: "pending",
        message: `Code already entered for @${target.username}. Waiting for them to enter your code (${me.friendCode}).`,
      });
    }

    // First half of the mutual exchange -> create pending request
    await userModel.findByIdAndUpdate(me._id, {
      $addToSet: { friendRequestsSent: target._id },
    });
    await userModel.findByIdAndUpdate(target._id, {
      $addToSet: { friendRequestsReceived: me._id },
    });

    const targetSocketId = getReciverSocketId(targetId);
    if (targetSocketId) {
      io.to(targetSocketId).emit("friendRequestReceived", {
        _id: me._id,
        username: me.username,
      });
    }

    return res.status(200).json({
      status: "pending",
      message: `Request sent to @${target.username}. Share your code (${me.friendCode}) so they can enter it too!`,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Connect friend error: ${error.message}`,
    });
  }
}

async function cancelFriendRequest(req, res) {
  try {
    const { targetId } = req.params;

    await userModel.findByIdAndUpdate(req.userId, {
      $pull: { friendRequestsSent: targetId },
    });
    await userModel.findByIdAndUpdate(targetId, {
      $pull: { friendRequestsReceived: req.userId },
    });

    return res.status(200).json({
      message: "Friend request cancelled",
    });
  } catch (error) {
    return res.status(500).json({
      message: `Cancel request error: ${error.message}`,
    });
  }
}

async function removeFriend(req, res) {
  try {
    const { friendId } = req.params;

    await userModel.findByIdAndUpdate(req.userId, {
      $pull: { friends: friendId },
    });
    await userModel.findByIdAndUpdate(friendId, {
      $pull: { friends: req.userId },
    });

    const targetSocketId = getReciverSocketId(friendId);
    if (targetSocketId) {
      io.to(targetSocketId).emit("friendRemoved", { friendId: req.userId });
    }

    await emitOnlineFriendsForUser(req.userId);
    await emitOnlineFriendsForUser(friendId);

    return res.status(200).json({
      message: "Friend removed. Chat is now locked again.",
    });
  } catch (error) {
    return res.status(500).json({
      message: `Remove friend error: ${error.message}`,
    });
  }
}

// HTTPS endpoint used by Android APK background location mode (works even when WebSocket sleeps)
async function updateLiveLocation(req, res) {
  try {
    const { lat, lng, accuracy, mode } = req.body;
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
      return res.status(400).json({ message: "Valid lat and lng are required" });
    }

    await userModel.findByIdAndUpdate(req.userId, {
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
    return res.status(200).json({ message: "Location updated" });
  } catch (error) {
    return res.status(500).json({
      message: `Update location error: ${error.message}`,
    });
  }
}

async function stopLiveLocation(req, res) {
  try {
    await userModel.findByIdAndUpdate(req.userId, {
      $set: {
        "locationSharing.enabled": false,
        "locationSharing.lat": null,
        "locationSharing.lng": null,
        "locationSharing.accuracy": null,
        "locationSharing.mode": "web",
        "locationSharing.updatedAt": null,
      },
    });

    await notifyAdminsOfLocationUpdate();
    return res.status(200).json({ message: "Location sharing stopped" });
  } catch (error) {
    return res.status(500).json({
      message: `Stop location error: ${error.message}`,
    });
  }
}

module.exports = {
  getCurrentUser,
  editProfile,
  getOtherUser,
  search,
  getFriendStatus,
  regenerateFriendCode,
  connectByFriendCode,
  cancelFriendRequest,
  removeFriend,
  updateLiveLocation,
  stopLiveLocation,
};
