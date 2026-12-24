const conversationModel = require("../models/conversation.model");
const messageModel = require("../models/message.model");
const userModel = require("../models/user.model");
const uploadOnCloudinary = require("../service/storage.service");
const { io, getReciverSocketId, emitToUser } = require("../socket/socket");
const { formatMessageForClient } = require("../utils/messageFormatter");
const {
  REPLY_POPULATE,
  scheduleAutoExpire,
  revealMessageCore,
} = require("../utils/vanishService");

async function areMutualFriends(userAId, userBId) {
  const userA = await userModel.findById(userAId).select("friends");
  if (!userA) return false;
  return userA.friends.some((id) => id.toString() === userBId.toString());
}

async function sendMessage(req, res) {
  try {
    const sender = req.userId;
    const { reciver } = req.params;
    const { message = "", replyTo = null, audioDuration = 0 } = req.body;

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

    if (imageFile) {
      image = await uploadOnCloudinary(imageFile.path);
    }

    if (audioFile) {
      audio = await uploadOnCloudinary(audioFile.path);
      messageType = "audio";
    }

    let validReplyTo = null;
    if (replyTo && typeof replyTo === "string") {
      const targetMsg = await messageModel.findById(replyTo).select("_id");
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
      audioDuration: Math.max(0, Number(audioDuration) || 0),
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
      conversationModel.findOne({
        partcipants: { $all: [sender, reciver] },
      }),
    ]);

    if (!existingConv) {
      await conversationModel.create({
        partcipants: [sender, reciver],
        messages: [created._id],
      });
    } else {
      existingConv.messages.push(created._id);
      await existingConv.save();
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

module.exports = {
  sendMessage,
  getMessages,
  revealMessage,
  editMessage,
  markMessagesAsSeen,
  deleteForMe,
  deleteForEveryone,
  adminPermanentDelete,
};
