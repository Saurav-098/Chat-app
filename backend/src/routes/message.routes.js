const express = require("express");
const authMiddleware = require("../middlewares/auth.middleware");
const messageController = require("../controllers/message.controller");
const upload = require("../middlewares/multer");

const router = express.Router();

router.post(
  "/send/:reciver",
  authMiddleware,
  upload.fields([
    { name: "image", maxCount: 1 },
    { name: "audio", maxCount: 1 },
  ]),
  messageController.sendMessage
);
router.get(
  "/pending-alerts",
  authMiddleware,
  messageController.getPendingAlerts
);
router.get("/get/:reciver", authMiddleware, messageController.getMessages);
router.post(
  "/reveal/:messageId",
  authMiddleware,
  messageController.revealMessage
);
router.put(
  "/edit/:messageId",
  authMiddleware,
  messageController.editMessage
);
router.put(
  "/seen/:senderId",
  authMiddleware,
  messageController.markMessagesAsSeen
);

// Soft-delete (keeps record in MongoDB)
router.delete(
  "/delete-for-me/:messageId",
  authMiddleware,
  messageController.deleteForMe
);
router.delete(
  "/delete-for-everyone/:messageId",
  authMiddleware,
  messageController.deleteForEveryone
);

// Hard-delete from MongoDB (Admin only)
router.delete(
  "/admin/:messageId",
  authMiddleware,
  messageController.adminPermanentDelete
);

module.exports = router;
