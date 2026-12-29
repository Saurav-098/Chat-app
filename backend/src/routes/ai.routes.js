const express = require("express");
const fs = require("fs");
const authMiddleware = require("../middlewares/auth.middleware");
const upload = require("../middlewares/multer");
const {
  ALLOWED_GIRL_VOICES,
  convertAudioToGirlVoice,
} = require("../service/geminiVoice.service");

const router = express.Router();

router.get("/status", authMiddleware, (req, res) => {
  return res.status(200).json({
    configured: Boolean(process.env.GEMINI_API_KEY?.trim()),
    voices: ALLOWED_GIRL_VOICES,
  });
});

router.post(
  "/girl-voice",
  authMiddleware,
  upload.single("audio"),
  async (req, res) => {
    const tempPath = req.file?.path || "";
    try {
      const { text = "", voiceName = "Aoede" } = req.body || {};

      if (!tempPath && !String(text).trim()) {
        return res.status(400).json({
          message: "Audio recording or text is required",
        });
      }

      const result = await convertAudioToGirlVoice({
        audioPath: tempPath,
        mimeType: req.file?.mimetype,
        textOverride: text,
        voiceName,
      });

      return res.status(200).json({
        audioBase64: result.wavBuffer.toString("base64"),
        mimeType: "audio/wav",
        durationSec: result.durationSec,
        transcript: result.transcript,
        voiceName: result.voiceName,
      });
    } catch (error) {
      const status = error.statusCode || 500;
      return res.status(status).json({
        message: error.message || "Failed to generate Gemini girl voice",
      });
    } finally {
      if (tempPath && fs.existsSync(tempPath)) {
        fs.unlink(tempPath, () => {});
      }
    }
  }
);

module.exports = router;
