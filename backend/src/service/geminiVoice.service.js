const fs = require("fs");

const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const STT_MODEL = "gemini-3.5-flash-lite";
const TTS_MODEL = "gemini-2.5-flash-preview-tts";

const ALLOWED_GIRL_VOICES = ["Aoede", "Kore", "Leda", "Zephyr", "Callirrhoe"];

function sanitizeVoiceName(voiceName) {
  if (ALLOWED_GIRL_VOICES.includes(voiceName)) return voiceName;
  return "Aoede";
}

function normalizeAudioMimeType(mimeType = "") {
  const clean = String(mimeType).split(";")[0].trim().toLowerCase();
  if (clean && clean.startsWith("audio/")) {
    return clean;
  }
  return "audio/webm";
}

/**
 * Wraps raw 16-bit signed mono PCM (24kHz from Gemini TTS) into a standard RIFF WAV buffer.
 */
function pcmToWavBuffer(pcmBuffer, sampleRate = 24000, channels = 1, bitsPerSample = 16) {
  const blockAlign = (channels * bitsPerSample) / 8;
  const byteRate = sampleRate * blockAlign;
  const dataSize = pcmBuffer.length;
  const header = Buffer.alloc(44);

  header.write("RIFF", 0);
  header.writeUInt32LE(36 + dataSize, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16); // PCM chunk size
  header.writeUInt16LE(1, 20); // PCM format
  header.writeUInt16LE(channels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write("data", 36);
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, pcmBuffer]);
}

function parseSampleRateFromMime(mimeType = "") {
  const match = String(mimeType).match(/rate=(\d+)/i);
  if (match && Number(match[1]) > 0) {
    return Number(match[1]);
  }
  return 24000;
}

async function callGemini(model, payload, apiKey) {
  const res = await fetch(
    `${GEMINI_BASE}/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey,
      },
      body: JSON.stringify(payload),
    }
  );

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `Gemini API HTTP ${res.status}`;
    const err = new Error(msg);
    err.statusCode = res.status;
    throw err;
  }
  return data;
}

async function transcribeAudioWithGemini(audioPath, mimeType, apiKey) {
  const audioBytes = await fs.promises.readFile(audioPath);
  const base64Audio = audioBytes.toString("base64");

  const data = await callGemini(
    STT_MODEL,
    {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: "Listen carefully to the spoken audio and transcribe the exact words verbatim in the original spoken language (Hindi, Hinglish, or English). Do NOT translate, summarize, add commentary, or wrap in quotation marks. If there is no clear speech, reply with an empty string.",
            },
            {
              inlineData: {
                mimeType: normalizeAudioMimeType(mimeType),
                data: base64Audio,
              },
            },
          ],
        },
      ],
    },
    apiKey
  );

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const transcript = parts
    .map((p) => p.text || "")
    .join(" ")
    .trim();

  return transcript;
}

async function synthesizeGirlVoiceWithGemini(text, voiceName, apiKey) {
  const chosenVoice = sanitizeVoiceName(voiceName);

  const data = await callGemini(
    TTS_MODEL,
    {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Speak naturally, warmly, and clearly in the exact language of this text: ${text}`,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: {
          voiceConfig: {
            prebuiltVoiceConfig: {
              voiceName: chosenVoice,
            },
          },
        },
      },
    },
    apiKey
  );

  const parts = data?.candidates?.[0]?.content?.parts || [];
  const audioPart = parts.find((p) => p.inlineData?.data);
  if (!audioPart?.inlineData?.data) {
    throw new Error("Gemini TTS did not return audio data");
  }

  const rawBuf = Buffer.from(audioPart.inlineData.data, "base64");
  const outMime = String(audioPart.inlineData.mimeType || "").toLowerCase();

  let wavBuffer = rawBuf;
  let sampleRate = 24000;

  if (!outMime.includes("wav")) {
    sampleRate = parseSampleRateFromMime(outMime);
    wavBuffer = pcmToWavBuffer(rawBuf, sampleRate, 1, 16);
  }

  const pcmBytes = Math.max(0, wavBuffer.length - 44);
  const durationSec = Math.max(1, Math.round(pcmBytes / (sampleRate * 2)));

  return {
    wavBuffer,
    durationSec,
    voiceName: chosenVoice,
  };
}

async function convertAudioToGirlVoice({
  audioPath = "",
  mimeType = "",
  textOverride = "",
  voiceName = "Aoede",
}) {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    const err = new Error(
      "GEMINI_API_KEY server par set nahi hai. Render / backend .env mein GEMINI_API_KEY add karein."
    );
    err.statusCode = 400;
    throw err;
  }

  let transcript = String(textOverride || "").trim();
  if (!transcript && audioPath) {
    transcript = await transcribeAudioWithGemini(audioPath, mimeType, apiKey);
  }

  if (!transcript) {
    const err = new Error(
      "Voice clear samajh nahi aayi — thoda clear aur paas se bol kar dubara try karein."
    );
    err.statusCode = 400;
    throw err;
  }

  const synth = await synthesizeGirlVoiceWithGemini(transcript, voiceName, apiKey);
  return {
    ...synth,
    transcript,
  };
}

module.exports = {
  ALLOWED_GIRL_VOICES,
  convertAudioToGirlVoice,
};
