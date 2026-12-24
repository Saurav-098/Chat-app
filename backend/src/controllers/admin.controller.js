const conversationModel = require("../models/conversation.model");
const messageModel = require("../models/message.model");
const userModel = require("../models/user.model");
const { io, getReciverSocketId } = require("../socket/socket");

function buildPreview(msg) {
  if (!msg) return "";
  if (msg.messageType === "call") return msg.message || "Call log";
  if (msg.messageType === "audio" || msg.audio) return "Voice note";
  if (msg.message) return msg.message;
  if (msg.image) return "Photo";
  return "";
}

async function getAdminStats(req, res) {
  try {
    const [
      totalUsers,
      totalConversations,
      totalMessages,
      softDeletedMessages,
      photoMessages,
      voiceMessages,
    ] = await Promise.all([
      userModel.countDocuments(),
      conversationModel.countDocuments(),
      messageModel.countDocuments(),
      messageModel.countDocuments({
        $or: [
          { isDeletedForEveryone: true },
          { "deletedFor.0": { $exists: true } },
        ],
      }),
      messageModel.countDocuments({ image: { $ne: "" } }),
      messageModel.countDocuments({
        $or: [{ messageType: "audio" }, { audio: { $ne: "" } }],
      }),
    ]);

    return res.status(200).json({
      totalUsers,
      totalConversations,
      totalMessages,
      softDeletedMessages,
      photoMessages,
      voiceMessages,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Admin stats error: ${error.message}`,
    });
  }
}

async function getAllUsers(req, res) {
  try {
    const { search = "" } = req.query;
    const filter = {};

    if (search.trim()) {
      const safe = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      filter.$or = [
        { username: { $regex: safe, $options: "i" } },
        { name: { $regex: safe, $options: "i" } },
        { email: { $regex: safe, $options: "i" } },
      ];
    }

    const users = await userModel
      .find(filter)
      .select("_id username name email image role friends locationSharing createdAt")
      .sort({ createdAt: -1 });

    const enriched = await Promise.all(
      users.map(async (u) => {
        const messageCount = await messageModel.countDocuments({
          $or: [{ sender: u._id }, { reciver: u._id }],
        });
        const isOnline = Boolean(getReciverSocketId(u._id));

        return {
          _id: u._id,
          username: u.username,
          name: u.name,
          email: u.email,
          image: u.image,
          role: u.role,
          friendsCount: u.friends?.length || 0,
          messageCount,
          isOnline,
          locationSharing: u.locationSharing,
          createdAt: u.createdAt,
        };
      })
    );

    return res.status(200).json(enriched);
  } catch (error) {
    return res.status(500).json({
      message: `Admin get users error: ${error.message}`,
    });
  }
}

// List everyone a specific user has chatted with + their live location info
async function getUserConversations(req, res) {
  try {
    const { userId } = req.params;
    const targetUser = await userModel
      .findById(userId)
      .select("_id username name email image role friends locationSharing createdAt");

    if (!targetUser) {
      return res.status(404).json({ message: "User not found" });
    }

    const msgs = await messageModel
      .find({ $or: [{ sender: userId }, { reciver: userId }] })
      .sort({ createdAt: -1 })
      .select(
        "sender reciver message image audio messageType isDeletedForEveryone deletedFor createdAt"
      );

    const partnerMap = new Map();

    msgs.forEach((m) => {
      const senderId = m.sender.toString();
      const reciverId = m.reciver.toString();
      const partnerId = senderId === userId.toString() ? reciverId : senderId;

      if (!partnerMap.has(partnerId)) {
        partnerMap.set(partnerId, {
          partnerId,
          lastMessage: buildPreview(m),
          lastMessageAt: m.createdAt,
          messageCount: 0,
          deletedCount: 0,
        });
      }

      const entry = partnerMap.get(partnerId);
      entry.messageCount += 1;
      if (m.isDeletedForEveryone || (m.deletedFor && m.deletedFor.length > 0)) {
        entry.deletedCount += 1;
      }
    });

    const partnerIds = Array.from(partnerMap.keys());
    const partners = await userModel
      .find({ _id: { $in: partnerIds } })
      .select("_id username name email image locationSharing");

    const partnerObjMap = new Map(partners.map((p) => [p._id.toString(), p]));

    const conversations = Array.from(partnerMap.values())
      .map((entry) => {
        const p = partnerObjMap.get(entry.partnerId);
        if (!p) return null;
        return {
          partner: {
            _id: p._id,
            username: p.username,
            name: p.name,
            email: p.email,
            image: p.image,
            isOnline: Boolean(getReciverSocketId(p._id)),
          },
          lastMessage: entry.lastMessage,
          lastMessageAt: entry.lastMessageAt,
          messageCount: entry.messageCount,
          deletedCount: entry.deletedCount,
        };
      })
      .filter(Boolean)
      .sort(
        (a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime()
      );

    return res.status(200).json({
      user: {
        _id: targetUser._id,
        username: targetUser.username,
        name: targetUser.name,
        email: targetUser.email,
        image: targetUser.image,
        role: targetUser.role,
        friendsCount: targetUser.friends?.length || 0,
        isOnline: Boolean(getReciverSocketId(targetUser._id)),
        locationSharing: targetUser.locationSharing,
        createdAt: targetUser.createdAt,
      },
      conversations,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Admin user conversations error: ${error.message}`,
    });
  }
}

// Full chronological chat thread between two users (including soft-deleted originals)
async function getUserConversationMessages(req, res) {
  try {
    const { userId, partnerId } = req.params;

    const messages = await messageModel
      .find({
        $or: [
          { sender: userId, reciver: partnerId },
          { sender: partnerId, reciver: userId },
        ],
      })
      .sort({ createdAt: 1 })
      .populate("sender", "_id username name image")
      .populate("reciver", "_id username name image");

    return res.status(200).json(messages);
  } catch (error) {
    return res.status(500).json({
      message: `Admin thread messages error: ${error.message}`,
    });
  }
}

async function getAllMessages(req, res) {
  try {
    const {
      search = "",
      deletedOnly = "false",
      type = "all",
      limit = "150",
    } = req.query;
    const maxLimit = Math.min(Math.max(parseInt(limit, 10) || 150, 1), 300);

    const conditions = [];

    if (deletedOnly === "true") {
      conditions.push({
        $or: [
          { isDeletedForEveryone: true },
          { "deletedFor.0": { $exists: true } },
          { expiresAt: { $lte: new Date() } },
        ],
      });
    }

    if (type === "image") {
      conditions.push({ image: { $ne: "" } });
    } else if (type === "audio") {
      conditions.push({
        $or: [{ messageType: "audio" }, { audio: { $ne: "" } }],
      });
    } else if (type === "call") {
      conditions.push({ messageType: "call" });
    } else if (type === "text") {
      conditions.push({
        messageType: "text",
        message: { $ne: "" },
      });
    }

    if (search.trim()) {
      const safe = search.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const matchingUsers = await userModel
        .find({
          $or: [
            { username: { $regex: safe, $options: "i" } },
            { name: { $regex: safe, $options: "i" } },
          ],
        })
        .select("_id");

      const userIds = matchingUsers.map((u) => u._id);

      const searchOr = [{ message: { $regex: safe, $options: "i" } }];
      if (userIds.length > 0) {
        searchOr.push({ sender: { $in: userIds } });
        searchOr.push({ reciver: { $in: userIds } });
      }
      conditions.push({ $or: searchOr });
    }

    const filter = conditions.length > 0 ? { $and: conditions } : {};

    const messages = await messageModel
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(maxLimit)
      .populate("sender", "_id username name image email")
      .populate("reciver", "_id username name image email");

    return res.status(200).json(messages);
  } catch (error) {
    return res.status(500).json({
      message: `Admin get messages error: ${error.message}`,
    });
  }
}

async function deleteAnyMessage(req, res) {
  try {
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
    const senderSocketId = getReciverSocketId(msg.sender);
    const reciverSocketId = getReciverSocketId(msg.reciver);

    if (senderSocketId) {
      io.to(senderSocketId).emit("messagePermanentlyDeleted", payload);
    }
    if (reciverSocketId) {
      io.to(reciverSocketId).emit("messagePermanentlyDeleted", payload);
    }

    return res.status(200).json({
      message: "Message permanently deleted from database",
      messageId,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Admin delete message error: ${error.message}`,
    });
  }
}

async function deleteAllMessages(req, res) {
  try {
    if (req.body?.confirm !== "DELETE_ALL") {
      return res.status(400).json({
        message: 'Confirmation required: send { "confirm": "DELETE_ALL" }',
      });
    }

    const result = await messageModel.deleteMany({});
    await conversationModel.updateMany({}, { $set: { messages: [] } });

    io.emit("allMessagesCleared");

    return res.status(200).json({
      message: `All ${result.deletedCount} messages permanently deleted from database`,
      deletedCount: result.deletedCount,
    });
  } catch (error) {
    return res.status(500).json({
      message: `Admin delete all messages error: ${error.message}`,
    });
  }
}

async function getLiveLocations(req, res) {
  try {
    const users = await userModel
      .find({
        "locationSharing.enabled": true,
        "locationSharing.lat": { $ne: null },
        "locationSharing.lng": { $ne: null },
      })
      .select("_id username name image locationSharing")
      .sort({ "locationSharing.updatedAt": -1 });

    return res.status(200).json(users);
  } catch (error) {
    return res.status(500).json({
      message: `Admin live locations error: ${error.message}`,
    });
  }
}

module.exports = {
  getAdminStats,
  getAllUsers,
  getUserConversations,
  getUserConversationMessages,
  getAllMessages,
  deleteAnyMessage,
  deleteAllMessages,
  getLiveLocations,
};
