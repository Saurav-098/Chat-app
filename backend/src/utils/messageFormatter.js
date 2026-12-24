function formatMessageForClient(msg, viewerId) {
  const obj = typeof msg.toObject === "function" ? msg.toObject() : { ...msg };

  if (obj.replyTo && typeof obj.replyTo === "object") {
    const replyExpired =
      obj.replyTo.expiresAt && new Date(obj.replyTo.expiresAt) <= new Date();
    const replyHidden =
      viewerId &&
      String(obj.replyTo.reciver) === String(viewerId) &&
      !obj.replyTo.isRevealed;

    if (obj.replyTo.isDeletedForEveryone || replyExpired || replyHidden) {
      obj.replyTo = {
        ...obj.replyTo,
        message: replyHidden ? "." : "",
        image: "",
        audio: "",
      };
    }
  }

  if (obj.isDeletedForEveryone) {
    return {
      ...obj,
      message: "",
      image: "",
      audio: "",
      audioDuration: 0,
      callInfo: null,
    };
  }

  const isReceiver = viewerId && String(obj.reciver) === String(viewerId);
  if (isReceiver && !obj.isRevealed) {
    // Mask ALL content (text, emoji, photo, voice note, VC log) until receiver clicks "."
    return {
      _id: obj._id,
      sender: obj.sender,
      reciver: obj.reciver,
      message: "",
      image: "",
      audio: "",
      audioDuration: 0,
      messageType: "text",
      callInfo: null,
      replyTo: null,
      isEdited: false,
      isDeletedForEveryone: false,
      isRevealed: false,
      revealedAt: null,
      expiresAt: null,
      isHiddenForReceiver: true,
      status: obj.status,
      createdAt: obj.createdAt,
      updatedAt: obj.updatedAt,
    };
  }

  return {
    ...obj,
    isHiddenForReceiver: false,
  };
}

module.exports = { formatMessageForClient };
