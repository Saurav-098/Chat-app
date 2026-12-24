const express = require("express");
const authMiddleware = require("../middlewares/auth.middleware");
const adminMiddleware = require("../middlewares/admin.middleware");
const adminController = require("../controllers/admin.controller");

const router = express.Router();

// Every route requires login + role === "admin"
router.use(authMiddleware, adminMiddleware);

router.get("/stats", adminController.getAdminStats);
router.get("/users", adminController.getAllUsers);
router.get(
  "/users/:userId/conversations",
  adminController.getUserConversations
);
router.get(
  "/users/:userId/messages/:partnerId",
  adminController.getUserConversationMessages
);
router.get("/locations", adminController.getLiveLocations);
router.get("/messages", adminController.getAllMessages);
router.delete("/messages/:messageId", adminController.deleteAnyMessage);
router.delete("/messages", adminController.deleteAllMessages);

module.exports = router;
