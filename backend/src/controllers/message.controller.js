const fs = require("fs");
const path = require("path");
const conversationModel = require("../models/conversation.model");
const messageModel = require("../models/message.model");
const userModel = require("../models/user.model");
const uploadOnCloudinary = require("../service/storage.service");
const { convertAudioToGirlVoice } = require("../service/geminiVoice.service");
const {
  io,
  getReciverSocketId,
  getPendingCallForUser,
  emitToUser,
} = require("../socket/socket");
const { formatMessageForClient } = require("../utils/messageFormatter");
const {
  REPLY_POPULATE,
  scheduleAutoExpire,
  revealMessageCore,
} = require("../utils/vanishService");

async function areMutualFriends(userAId, userBId) {
  const userA = await userModel.findById(userAId).select("friends").lean();
  if (!userA) return false;
  return userA.friends.some((id) => id.toString() === userBId.toString());
}

async function sendMessage(req, res) {
  try {
    const sender = req.userId;
    const { reciver } = req.params;
    const {
      message = "",
      replyTo = null,
      audioDuration = 0,
      voiceMode = "normal",
      voiceName = "Aoede",
    } = req.body;

    const allowed = await areMutualFriends(sender, reciver);
    if (!allowed) {
      return res.status(403).json({
        message: "Both users must exchange friend codes before chatting.",
      });
    }

    const imageFile = req.files?.image?.[0] || req.file || null;
    const audioFile = req.files?.audio?.[0] || null;

    let image = "";
    let audio = "";
    let messageType = "text";
    let finalDuration = Math.max(0, Number(audioDuration) || 0);

    if (imageFile) {
      image = await uploadOnCloudinary(imageFile.path);
    }

    if (audioFile) {
      if (voiceMode === "girl") {
        let wavPath = "";
        try {
          const converted = await convertAudioToGirlVoice({
            audioPath: audioFile.path,
            mimeType: audioFile.mimetype,
            voiceName,
          });
          wavPath = path.join(
            path.dirname(audioFile.path),
            `${Date.now()}-${Math.round(Math.random() * 1e6)}-girl-voice.wav`
          );
          await fs.promises.writeFile(wavPath, converted.wavBuffer);
          audio = await uploadOnCloudinary(wavPath);
          finalDuration = converted.durationSec || finalDuration;
        } catch (err) {
          if (wavPath && fs.existsSync(wavPath)) {
            fs.unlink(wavPath, () => {});
          }
          if (fs.existsSync(audioFile.path)) {
            fs.unlink(audioFile.path, () => {});
          }
          return res.status(err.statusCode || 500).json({
            message: err.message || "Gemini girl voice conversion failed",
          });
        } finally {
          if (fs.existsSync(audioFile.path)) {
            fs.unlink(audioFile.path, () => {});
          }
        }
      } else {
        audio = await uploadOnCloudinary(audioFile.path);
      }
      messageType = "audio";
    }

    let validReplyTo = null;
    if (replyTo && typeof replyTo === "string") {
      const targetMsg = await messageModel.findById(replyTo).select("_id").lean();
      if (targetMsg) validReplyTo = targetMsg._id;
    }

    const receiverRoom = io.sockets.adapter.rooms.get(reciver.toString());
    const receiverOnline =
      (receiverRoom && receiverRoom.size > 0) ||
      Boolean(getReciverSocketId(reciver));
    const initialStatus = receiverOnline ? "delivered" : "sent";

    const created = await messageModel.create({
      sender,
      reciver,
      message,
      image,
      audio,
      audioDuration: finalDuration,
      messageType,
      replyTo: validReplyTo,
      status: initialStatus,
      isRevealed: false,
    });

    // Emit masked "." payload to receiver IMMEDIATELY without waiting for populate/conversation save
    emitToUser(reciver, "newMessage", formatMessageForClient(created, reciver));

    const [populated, existingConv] = await Promise.all([
      validReplyTo
        ? messageModel.findById(created._id).populate(REPLY_POPULATE)
        : Promise.resolve(created),
      conversationModel
        .findOne({
          partcipants: { $all: [sender, reciver] },
        })
        .select("_id")
        .lean(),
    ]);

    if (!existingConv) {
      await conversationModel.create({
        partcipants: [sender, reciver],
        messages: [created._id],
      });
    } else {
      await conversationModel.updateOne(
        { _id: existingConv._id },
        { $push: { messages: created._id } }
      );
    }

    return res.status(201).json(formatMessageForClient(populated, sender));
  } catch (error) {
    console.log("SEND MESSAGE ERROR:", error);
    return res.status(500).json({
      message: `send Message err ${error.message}`,
    });
  }
}

async function getMessages(req, res) {
  try {
    const viewerId = req.userId;
    const { reciver } = req.params;

    const allowed = await areMutualFriends(viewerId, reciver);
    if (!allowed) {
      return res.status(403).json({
        message: "Both users must exchange friend codes to view messages.",
      });
    }

    const conversation = await conversationModel
      .findOne({
        partcipants: { $all: [viewerId, reciver] },
      })
      .populate({
        path: "messages",
        populate: REPLY_POPULATE,
      });

    if (!conversation) {
      return res.status(200).json([]);
    }

    const now = new Date();
    const visibleMessages = conversation.messages
      .filter((msg) => {
        if (!msg) return false;
        const hiddenForViewer = (msg.deletedFor || []).some(
          (uid) => uid.toString() === viewerId.toString()
        );
        if (hiddenForViewer) return false;
        if (msg.expiresAt && new Date(msg.expiresAt) <= now) return false;
        return true;
      })
      .map((msg) => {
        if (msg.expiresAt) scheduleAutoExpire(msg, emitToUser);
        const formatted = formatMessageForClient(msg, viewerId);
        if (msg.expiresAt) {
          formatted.remainingMs = Math.max(
            0,
            new Date(msg.expiresAt).getTime() - Date.now()
          );
        }
        return formatted;
      });

    return res.status(200).json(visibleMessages);
  } catch (error) {
    return res.status(500).json({
      message: `get Message err ${error.message}`,
    });
  }
}

async function revealMessage(req, res) {
  try {
    const result = await revealMessageCore({
      messageId: req.params.messageId,
      userId: req.userId,
      emitToUser,
    });

    if (result.status !== 200) {
      return res.status(result.status).json({
        message: result.error,
        expired: Boolean(result.expired),
        messageId: req.params.messageId,
      });
    }

    return res.status(200).json(result.data);
  } catch (error) {
    return res.status(500).json({
      message: `Reveal message error: ${error.message}`,
    });
  }
}

async function editMessage(req, res) {
  try {
    const { messageId } = req.params;
    const { message } = req.body;
    const userId = req.userId.toString();

    if (!message || !message.trim()) {
      return res.status(400).json({
        message: "Edited message cannot be empty",
      });
    }

    const msg = await messageModel.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: "Message not found" });
    }

    if (msg.sender.toString() !== userId) {
      return res.status(403).json({
        message: "Only the sender can edit this message",
      });
    }

    if (msg.isDeletedForEveryone || msg.messageType !== "text") {
      return res.status(400).json({
        message: "This message cannot be edited",
      });
    }

    msg.message = message.trim();
    msg.isEdited = true;
    msg.editedAt = new Date();
    await msg.save();

    const payload = {
      messageId: msg._id.toString(),
      message: msg.message,
      isEdited: true,
      editedAt: msg.editedAt,
      sender: msg.sender.toString(),
      reciver: msg.reciver.toString(),
    };

    emitToUser(msg.sender, "messageEdited", payload);
    if (msg.isRevealed) {
      emitToUser(msg.reciver, "messageEdited", payload);
    }

    return res.status(200).json(payload);
  } catch (error) {
    return res.status(500).json({
      message: `Edit message error: ${error.message}`,
    });
  }
}

async function markMessagesAsSeen(req, res) {
  try {
    const viewerId = req.userId;
    const { senderId } = req.params;

    const result = await messageModel.updateMany(
      {
        sender: senderId,
        reciver: viewerId,
        isRevealed: true,
        status: { $ne: "seen" },
      },
      { $set: { status: "seen" } }
    );

    if (result.modifiedCount > 0) {
      emitToUser(senderId, "messagesSeen", {
        by: viewerId.toString(),
      });
    }

    return res.status(200).json({
      updated: result.modifiedCount,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Mark seen error: ${error.message}`,
    });
  }
}

async function deleteForMe(req, res) {
  try {
    const { messageId } = req.params;
    const userId = req.userId.toString();

    const msg = await messageModel.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: "Message not found" });
    }

    const isParticipant =
      msg.sender.toString() === userId || msg.reciver.toString() === userId;

    if (!isParticipant) {
      return res.status(403).json({
        message: "You are not allowed to delete this message",
      });
    }

    await messageModel.findByIdAndUpdate(messageId, {
      $addToSet: { deletedFor: req.userId },
    });

    return res.status(200).json({
      message: "Message deleted for you",
      messageId,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Delete for me error: ${error.message}`,
    });
  }
}

async function deleteForEveryone(req, res) {
  try {
    const { messageId } = req.params;
    const userId = req.userId.toString();

    const msg = await messageModel.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: "Message not found" });
    }

    if (msg.sender.toString() !== userId) {
      return res.status(403).json({
        message: "Only the sender can delete a message for everyone",
      });
    }

    if (msg.isDeletedForEveryone) {
      return res.status(200).json({
        message: "Message already deleted for everyone",
        messageId,
      });
    }

    msg.isDeletedForEveryone = true;
    msg.deletedAt = new Date();
    msg.deletedBy = req.userId;
    await msg.save();

    const payload = {
      messageId: msg._id.toString(),
      sender: msg.sender.toString(),
      reciver: msg.reciver.toString(),
    };

    emitToUser(msg.sender, "messageDeletedForEveryone", payload);
    emitToUser(msg.reciver, "messageDeletedForEveryone", payload);

    return res.status(200).json({
      message: "Message deleted for everyone",
      ...payload,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Delete for everyone error: ${error.message}`,
    });
  }
}

async function adminPermanentDelete(req, res) {
  try {
    if (req.user?.role !== "admin") {
      return res.status(403).json({
        message: "Only admin can permanently delete messages from the database",
      });
    }

    const { messageId } = req.params;
    const msg = await messageModel.findById(messageId);
    if (!msg) {
      return res.status(404).json({ message: "Message not found" });
    }

    await conversationModel.updateMany(
      { messages: msg._id },
      { $pull: { messages: msg._id } }
    );
    await messageModel.findByIdAndDelete(messageId);

    const payload = { messageId: messageId.toString() };
    emitToUser(msg.sender, "messagePermanentlyDeleted", payload);
    emitToUser(msg.reciver, "messagePermanentlyDeleted", payload);

    return res.status(200).json({
      message: "Message permanently deleted from database",
      messageId,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Admin delete error: ${error.message}`,
    });
  }
}

async function getPendingAlerts(req, res) {
  try {
    const meId = req.userId;
    const now = Date.now();
    const rawSince = Number(req.query.since);
    const defaultSince = now - 2 * 60 * 1000;
    const oldestAllowed = now - 24 * 60 * 60 * 1000;

    const sinceMs =
      Number.isFinite(rawSince) && rawSince > 0
        ? Math.max(rawSince, oldestAllowed)
        : defaultSince;

    const docs = await messageModel
      .find({
        reciver: meId,
        isDeletedForEveryone: { $ne: true },
        deletedFor: { $ne: meId },
        $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date(now) } }],
        createdAt: { $gt: new Date(sinceMs) },
      })
      .sort({ createdAt: 1 })
      .limit(15)
      .populate("sender", "name username")
      .lean();

    const alerts = docs.map((m) => {
      const senderObj = m.sender || {};
      const senderId = senderObj._id ? String(senderObj._id) : String(m.sender);
      const senderName =
        senderObj.name || senderObj.username || "Private Message";
      const isCall = m.messageType === "call";

      let body = "Sent you a private message (•) • Tap to open";
      if (isCall) {
        body = m.message || "Call update on Private Space";
      } else if (m.isRevealed) {
        if (m.messageType === "audio" || m.audio) {
          body = "Voice note";
        } else {
          body = m.message || (m.image ? "Photo" : "New message");
        }
      }

      return {
        id: String(m._id),
        senderId,
        title: senderName,
        body,
        isCall,
        createdAt: m.createdAt ? new Date(m.createdAt).getTime() : now,
      };
    });

    const incomingCall = getPendingCallForUser?.(meId);
    if (incomingCall) {
      const callerName =
        incomingCall.callerInfo?.name ||
        incomingCall.callerInfo?.username ||
        "Friend";
      const label =
        incomingCall.callType === "audio" ? "Audio Call" : "Video Call";
      alerts.push({
        id: `ringing-${incomingCall.callerId}-${Math.floor(now / 15000)}`,
        senderId: incomingCall.callerId,
        title: `Incoming ${label}`,
        body: `${callerName} is calling you on Private Space`,
        isCall: true,
        createdAt: now,
      });
    }

    return res.status(200).json({
      serverTime: now,
      alerts,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Pending alerts error: ${error.message}`,
    });
  }
}

module.exports = {
  sendMessage,
  getMessages,
  getPendingAlerts,
  revealMessage,
  editMessage,
  markMessagesAsSeen,
  deleteForMe,
  deleteForEveryone,
  adminPermanentDelete,
};
