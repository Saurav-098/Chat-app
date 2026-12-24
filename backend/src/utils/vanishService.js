const messageModel = require("../models/message.model");
const { formatMessageForClient } = require("./messageFormatter");

const AUTO_VANISH_MS = 30 * 1000; // 30 seconds after receiver clicks "."
const expiryTimers = new Map();

const REPLY_POPULATE = {
  path: "replyTo",
  select:
    "_id sender reciver message image audio messageType isDeletedForEveryone isRevealed expiresAt",
};

function scheduleAutoExpire(msg, emitToUser) {
  const messageId = msg._id.toString();
  if (expiryTimers.has(messageId)) return;

  const delay = msg.expiresAt
    ? Math.max(0, new Date(msg.expiresAt).getTime() - Date.now())
    : AUTO_VANISH_MS;

  const timer = setTimeout(() => {
    expiryTimers.delete(messageId);
    const payload = {
      messageId,
      sender: msg.sender.toString(),
      reciver: msg.reciver.toString(),
    };

    emitToUser(msg.sender, "messageExpired", payload);
    emitToUser(msg.reciver, "messageExpired", payload);
  }, delay);

  expiryTimers.set(messageId, timer);
}

// Single atomic DB update so "." opens instantly via WebSocket or HTTP
async function revealMessageCore({ messageId, userId, emitToUser }) {
  const uid = userId.toString();
  const existing = await messageModel
    .findById(messageId)
    .populate(REPLY_POPULATE);

  if (!existing) {
    return { status: 404, error: "Message not found" };
  }

  if (existing.reciver.toString() !== uid) {
    return { status: 403, error: "Only the receiver can open this message" };
  }

  const now = new Date();
  if (existing.expiresAt && new Date(existing.expiresAt) <= now) {
    return { status: 410, error: "Message has expired", expired: true };
  }

  if (!existing.isRevealed) {
    const expiresAt = new Date(now.getTime() + AUTO_VANISH_MS);
    const updated = await messageModel
      .findOneAndUpdate(
        { _id: messageId, reciver: uid, isRevealed: { $ne: true } },
        {
          $set: {
            isRevealed: true,
            revealedAt: now,
            expiresAt,
            status: "seen",
          },
        },
        { new: true }
      )
      .populate(REPLY_POPULATE);

    const finalDoc = updated || existing;
    scheduleAutoExpire(finalDoc, emitToUser);

    // Immediately notify sender so their 30s countdown + blue tick starts live
    emitToUser(finalDoc.sender, "messageRevealed", {
      messageId: finalDoc._id.toString(),
      revealedAt: finalDoc.revealedAt,
      expiresAt: finalDoc.expiresAt,
      remainingMs: AUTO_VANISH_MS,
    });
    emitToUser(finalDoc.sender, "messagesSeen", {
      by: uid,
    });

    const formatted = formatMessageForClient(finalDoc, uid);
    formatted.remainingMs = Math.max(
      0,
      new Date(finalDoc.expiresAt).getTime() - Date.now()
    );
    return { status: 200, data: formatted };
  }

  scheduleAutoExpire(existing, emitToUser);
  const formatted = formatMessageForClient(existing, uid);
  formatted.remainingMs = existing.expiresAt
    ? Math.max(0, new Date(existing.expiresAt).getTime() - Date.now())
    : AUTO_VANISH_MS;

  return { status: 200, data: formatted };
}

module.exports = {
  AUTO_VANISH_MS,
  REPLY_POPULATE,
  scheduleAutoExpire,
  revealMessageCore,
};
