const mongoose = require("mongoose");

const messgeSchema = new mongoose.Schema(
  {
    sender: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    reciver: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      required: true,
    },
    message: {
      type: String,
      default: "",
    },
    image: {
      type: String,
      default: "",
    },
    audio: {
      type: String,
      default: "",
    },
    audioDuration: {
      type: Number,
      default: 0,
    },
    messageType: {
      type: String,
      enum: ["text", "call", "audio"],
      default: "text",
    },
    callInfo: {
      callType: {
        type: String,
        enum: ["video", "audio"],
      },
      status: {
        type: String,
        enum: ["completed", "declined", "missed"],
      },
      duration: {
        type: Number,
        default: 0,
      },
    },
    replyTo: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "message",
      default: null,
    },
    isEdited: {
      type: Boolean,
      default: false,
    },
    editedAt: {
      type: Date,
      default: null,
    },
    // Soft-delete fields: regular users NEVER remove documents from MongoDB
    deletedFor: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: "user",
      },
    ],
    isDeletedForEveryone: {
      type: Boolean,
      default: false,
    },
    deletedAt: {
      type: Date,
      default: null,
    },
    deletedBy: {
      type: mongoose.Schema.Types.ObjectId,
      ref: "user",
      default: null,
    },
    status: {
      type: String,
      enum: ["sent", "delivered", "seen"],
      default: "sent",
    },
    // Tap-to-reveal "." + 30s auto-vanish (document remains in DB for Admin)
    isRevealed: {
      type: Boolean,
      default: false,
    },
    revealedAt: {
      type: Date,
      default: null,
    },
    expiresAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

messgeSchema.index({ sender: 1, reciver: 1, createdAt: -1 });
messgeSchema.index({ reciver: 1, sender: 1, createdAt: -1 });
messgeSchema.index({ reciver: 1, isRevealed: 1, expiresAt: 1 });

const messageModel = mongoose.model("message", messgeSchema);

module.exports = messageModel;
