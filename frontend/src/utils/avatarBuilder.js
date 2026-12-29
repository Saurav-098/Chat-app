// Photo-to-Character AI Face Cropper + Animated Subway Runner Renderer
// Uses MediaPipe FaceDetector when available (with fast smart-portrait fallback) so any uploaded photo
// becomes a centered stylized character face on a running Boy/Girl Subway character.

let faceDetectorPromise = null;

async function getFaceDetector() {
  if (faceDetectorPromise) return faceDetectorPromise;

  faceDetectorPromise = (async () => {
    try {
      const vision = await import("@mediapipe/tasks-vision");
      const fileset = await vision.FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );
      return await vision.FaceDetector.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
        },
        runningMode: "IMAGE",
        minDetectionConfidence: 0.45,
      });
    } catch {
      return null;
    }
  })();

  return faceDetectorPromise;
}

function loadImageElement(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    if (!src.startsWith("data:") && !src.startsWith("blob:")) {
      img.crossOrigin = "anonymous";
    }
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

/**
 * Converts a File or image URL into a compact centered face-portrait dataURL (~18KB)
 * ready for live Socket.IO sharing and Subway character rendering.
 */
export async function processPhotoToAvatar(source) {
  if (!source) return null;

  let srcUrl = source;
  if (typeof source !== "string") {
    srcUrl = await fileToDataUrl(source);
  }

  const img = await loadImageElement(srcUrl);
  const w = img.naturalWidth || img.width;
  const h = img.naturalHeight || img.height;
  if (!w || !h) return null;

  // Smart default upper-center portrait crop
  let side = Math.min(w, h) * 0.78;
  let sx = (w - side) / 2;
  let sy = Math.max(0, h * 0.08);
  if (sy + side > h) {
    sy = Math.max(0, (h - side) / 2);
  }

  // Try MediaPipe AI face detection with a quick 1.5s timeout so UX stays instant
  try {
    const detector = await Promise.race([
      getFaceDetector(),
      new Promise((res) => setTimeout(() => res(null), 1500)),
    ]);
    if (detector) {
      const result = detector.detect(img);
      const box = result?.detections?.[0]?.boundingBox;
      if (box && box.width > 12 && box.height > 12) {
        const padSide = Math.max(box.width, box.height) * 1.55;
        const cx = box.originX + box.width / 2;
        const cy = box.originY + box.height * 0.44;
        side = Math.min(Math.max(padSide, 64), Math.min(w, h));
        sx = Math.max(0, Math.min(w - side, cx - side / 2));
        sy = Math.max(0, Math.min(h - side, cy - side / 2));
      }
    }
  } catch {
    // Keep smart fallback crop
  }

  const outSize = 168;
  const canvas = document.createElement("canvas");
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext("2d");

  ctx.drawImage(img, sx, sy, side, side, 0, 0, outSize, outSize);

  // Subtle cartoon brightness/contrast punch so face pops clearly on track
  const copyCanvas = document.createElement("canvas");
  copyCanvas.width = outSize;
  copyCanvas.height = outSize;
  const copyCtx = copyCanvas.getContext("2d");
  copyCtx.filter = "brightness(1.06) contrast(1.08) saturate(1.14)";
  copyCtx.drawImage(canvas, 0, 0);

  return copyCanvas.toDataURL("image/jpeg", 0.85);
}

/**
 * Draws a 3D-perspective animated Subway runner/chaser character with the player's face photo.
 */
export function drawSubwayCharacter(
  ctx,
  {
    x,
    groundY,
    scale = 1,
    gender = "boy",
    faceImage = null,
    label = "",
    phase = 0,
    jumpHeight = 0,
    isSliding = false,
    isStumbled = false,
    isChaser = false,
    hasBoost = false,
  }
) {
  const isGirl = gender === "girl";
  const primary = isGirl ? "#f43f5e" : "#2563eb";
  const secondary = isGirl ? "#ec4899" : "#06b6d4";
  const pants = isGirl ? "#312e81" : "#1e293b";
  const skin = "#fbd3b6";

  const swing = Math.sin(phase) * (isStumbled ? 0.25 : 1);
  const bounce = isSliding ? 0 : Math.abs(Math.cos(phase)) * 6;
  const yBase = groundY - jumpHeight - bounce;

  ctx.save();
  ctx.translate(x, yBase);
  ctx.scale(scale, scale);

  // Ground shadow
  ctx.save();
  ctx.translate(0, jumpHeight + bounce);
  const shadowScale = Math.max(0.45, 1 - jumpHeight / 170);
  ctx.fillStyle = "rgba(15, 23, 42, 0.34)";
  ctx.beginPath();
  ctx.ellipse(0, 4, 28 * shadowScale, 9 * shadowScale, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  if (isSliding) {
    ctx.scale(1.14, 0.62);
    ctx.translate(0, 12);
  } else if (isStumbled) {
    ctx.rotate(Math.sin(phase * 3) * 0.14);
  }

  // Turbo speed aura
  if (hasBoost) {
    ctx.fillStyle = "rgba(250, 204, 21, 0.26)";
    ctx.beginPath();
    ctx.ellipse(0, -48, 36, 56, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  // Chaser red-rose urgency ring
  if (isChaser) {
    ctx.strokeStyle = "rgba(251, 113, 133, 0.65)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 2, 32, 10, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Back leg
  ctx.save();
  ctx.translate(-8, -28);
  ctx.rotate(-swing * 0.55);
  ctx.fillStyle = pants;
  ctx.beginPath();
  ctx.roundRect(-6, 0, 12, 24, 6);
  ctx.fill();
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.roundRect(-7, 21, 15, 8, 4);
  ctx.fill();
  ctx.restore();

  // Front leg
  ctx.save();
  ctx.translate(8, -28);
  ctx.rotate(swing * 0.55);
  ctx.fillStyle = pants;
  ctx.beginPath();
  ctx.roundRect(-6, 0, 12, 24, 6);
  ctx.fill();
  ctx.fillStyle = secondary;
  ctx.beginPath();
  ctx.roundRect(-7, 21, 15, 8, 4);
  ctx.fill();
  ctx.restore();

  // Back arm
  ctx.save();
  ctx.translate(-17, -64);
  ctx.rotate(swing * 0.65 + 0.2);
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.roundRect(-5, 0, 10, 24, 5);
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, 25, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Front arm
  ctx.save();
  ctx.translate(17, -64);
  ctx.rotate(-swing * 0.65 - 0.2);
  ctx.fillStyle = primary;
  ctx.beginPath();
  ctx.roundRect(-5, 0, 10, 24, 5);
  ctx.fill();
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.arc(0, 25, 4.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // Hoodie / Jacket Torso
  const torsoGrad = ctx.createLinearGradient(0, -72, 0, -24);
  torsoGrad.addColorStop(0, primary);
  torsoGrad.addColorStop(1, secondary);
  ctx.fillStyle = torsoGrad;
  ctx.beginPath();
  ctx.roundRect(-18, -70, 36, 44, 12);
  ctx.fill();

  // Jacket zipper & emblem
  ctx.strokeStyle = "rgba(255,255,255,0.65)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(0, -68);
  ctx.lineTo(0, -28);
  ctx.stroke();

  if (isGirl) {
    // Ponytail / Flowing hair behind head
    ctx.fillStyle = "#3b1f2b";
    ctx.beginPath();
    ctx.ellipse(-18 + swing * 4, -84, 10, 18, 0.35, 0, Math.PI * 2);
    ctx.fill();
    ctx.beginPath();
    ctx.ellipse(18 - swing * 4, -84, 10, 18, -0.35, 0, Math.PI * 2);
    ctx.fill();
  }

  // Head / Photo Portrait Circle
  const headY = -94;
  const headR = 23;

  // Outer stylized character ring
  ctx.fillStyle = "#ffffff";
  ctx.beginPath();
  ctx.arc(0, headY, headR + 3, 0, Math.PI * 2);
  ctx.fill();

  ctx.save();
  ctx.beginPath();
  ctx.arc(0, headY, headR, 0, Math.PI * 2);
  ctx.clip();

  if (faceImage && faceImage.complete && faceImage.naturalWidth > 0) {
    ctx.drawImage(
      faceImage,
      -headR,
      headY - headR,
      headR * 2,
      headR * 2
    );
  } else {
    // Stylized default cartoon face when no photo is uploaded
    ctx.fillStyle = skin;
    ctx.fillRect(-headR, headY - headR, headR * 2, headR * 2);

    // Hair bangs
    ctx.fillStyle = isGirl ? "#3b1f2b" : "#1e293b";
    ctx.beginPath();
    ctx.arc(0, headY - 12, 22, Math.PI, Math.PI * 2);
    ctx.fill();

    // Eyes
    ctx.fillStyle = "#0f172a";
    ctx.beginPath();
    ctx.arc(-7, headY - 1, 2.8, 0, Math.PI * 2);
    ctx.arc(7, headY - 1, 2.8, 0, Math.PI * 2);
    ctx.fill();

    // Blush + Smile
    ctx.fillStyle = "rgba(244, 63, 94, 0.35)";
    ctx.beginPath();
    ctx.arc(-11, headY + 4, 3.5, 0, Math.PI * 2);
    ctx.arc(11, headY + 4, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#9f1239";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, headY + 4, 6, 0.2, Math.PI - 0.2);
    ctx.stroke();
  }
  ctx.restore();

  // Character border accent
  ctx.strokeStyle = secondary;
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(0, headY, headR + 1, 0, Math.PI * 2);
  ctx.stroke();

  // Boy Baseball Cap vs Girl Cute Headband Bow
  if (!isGirl) {
    ctx.fillStyle = primary;
    ctx.beginPath();
    ctx.arc(0, headY - 11, headR - 1, Math.PI * 1.05, Math.PI * 1.95);
    ctx.fill();
    ctx.fillStyle = secondary;
    ctx.beginPath();
    ctx.roundRect(-14, headY - 16, 36, 6, 3);
    ctx.fill();
  } else {
    ctx.strokeStyle = "#f43f5e";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(0, headY - 4, headR - 1, Math.PI * 1.12, Math.PI * 1.88);
    ctx.stroke();
    // Cute bow
    ctx.fillStyle = "#fb7185";
    ctx.beginPath();
    ctx.ellipse(-6, headY - headR - 2, 7, 4, -0.3, 0, Math.PI * 2);
    ctx.ellipse(6, headY - headR - 2, 7, 4, 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#fff1f2";
    ctx.beginPath();
    ctx.arc(0, headY - headR - 2, 3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Floating Name Pill
  if (label) {
    ctx.font = "bold 11px system-ui, sans-serif";
    const textW = ctx.measureText(label).width;
    const pillW = Math.min(110, textW + 14);
    ctx.fillStyle = isChaser
      ? "rgba(225, 29, 72, 0.9)"
      : "rgba(15, 23, 42, 0.85)";
    ctx.beginPath();
    ctx.roundRect(-pillW / 2, headY - headR - 28, pillW, 18, 9);
    ctx.fill();

    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 0, headY - headR - 19, pillW - 8);
  }

  ctx.restore();
}
