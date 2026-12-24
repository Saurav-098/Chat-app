const express = require("express");
const authMiddleware = require("../middlewares/auth.middleware");
const userController = require("../controllers/user.controller");
const upload = require("../middlewares/multer");

const router = express.Router();

router.get("/current", authMiddleware, userController.getCurrentUser);
router.get("/others", authMiddleware, userController.getOtherUser);
router.put(
  "/profile",
  authMiddleware,
  upload.single("image"),
  userController.editProfile
);
router.get("/search", authMiddleware, userController.search);

// Mutual friend-code routes
router.get("/friends/status", authMiddleware, userController.getFriendStatus);
router.post(
  "/friends/regenerate-code",
  authMiddleware,
  userController.regenerateFriendCode
);
router.post(
  "/friends/connect",
  authMiddleware,
  userController.connectByFriendCode
);
router.delete(
  "/friends/request/:targetId",
  authMiddleware,
  userController.cancelFriendRequest
);
router.delete(
  "/friends/:friendId",
  authMiddleware,
  userController.removeFriend
);

// Opt-in live location endpoints (used by Android APK background mode & web fallback)
router.post("/location", authMiddleware, userController.updateLiveLocation);
router.delete("/location", authMiddleware, userController.stopLiveLocation);

module.exports = router;
