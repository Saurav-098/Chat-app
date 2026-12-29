const express = require("express");

const router = express.Router();

router.get("/ota", (req, res) => {
  return res.status(200).json({
    githubManifestUrl:
      process.env.OTA_MANIFEST_URL ||
      "https://github.com/Saurav-098/Chat-app/releases/download/ota-latest/ota-manifest.json",
    frontendUrl:
      process.env.FRONTEND_URL || "https://chat-app-3fnl.onrender.com",
    minNativeVersion: 1,
  });
});

module.exports = router;
