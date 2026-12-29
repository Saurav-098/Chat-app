// Live Canvas Video Filters + MediaPipe Hand-Gesture FX (Heart, Peace, Thumbs Up)
// Draws filtered video + animated floating hearts onto a canvas so BOTH caller and receiver see them live.

export const VIDEO_FILTERS = [
  {
    id: "normal",
    label: "Normal",
    emoji: "🙂",
    ctxFilter: "none",
  },
  {
    id: "beauty",
    label: "Glow",
    emoji: "✨",
    ctxFilter: "brightness(1.1) contrast(1.03) saturate(1.12)",
    bloom: true,
    tint: "rgba(255, 228, 230, 0.08)",
  },
  {
    id: "soft-pink",
    label: "Soft Pink",
    emoji: "🌸",
    ctxFilter: "brightness(1.08) contrast(1.04) saturate(1.18)",
    tint: "rgba(244, 114, 182, 0.14)",
    vignette: "rgba(190, 24, 93, 0.18)",
  },
  {
    id: "rose-gold",
    label: "Rose Gold",
    emoji: "💖",
    ctxFilter: "brightness(1.06) contrast(1.06) sepia(0.18) saturate(1.28)",
    tint: "rgba(251, 146, 160, 0.14)",
    vignette: "rgba(136, 19, 55, 0.24)",
  },
  {
    id: "golden",
    label: "Golden",
    emoji: "🌅",
    ctxFilter: "brightness(1.07) contrast(1.08) sepia(0.26) saturate(1.32)",
    tint: "rgba(251, 191, 36, 0.12)",
    vignette: "rgba(120, 53, 15, 0.22)",
  },
  {
    id: "peach",
    label: "Peach",
    emoji: "🍑",
    ctxFilter: "brightness(1.12) contrast(1.02) saturate(1.2)",
    tint: "rgba(253, 186, 116, 0.16)",
  },
  {
    id: "lavender",
    label: "Lavender",
    emoji: "💜",
    ctxFilter: "brightness(1.05) contrast(1.05) saturate(1.15) hue-rotate(-10deg)",
    tint: "rgba(192, 132, 252, 0.15)",
    vignette: "rgba(88, 28, 135, 0.22)",
  },
  {
    id: "cool-mint",
    label: "Cool Mint",
    emoji: "🧊",
    ctxFilter: "brightness(1.05) contrast(1.08) saturate(1.12) hue-rotate(8deg)",
    tint: "rgba(45, 212, 191, 0.1)",
  },
  {
    id: "dreamy",
    label: "Dreamy",
    emoji: "☁️",
    ctxFilter: "brightness(1.12) contrast(0.95) saturate(1.15)",
    bloom: true,
    tint: "rgba(255, 241, 242, 0.14)",
    vignette: "rgba(244, 114, 182, 0.25)",
  },
  {
    id: "vintage",
    label: "Vintage",
    emoji: "🎞️",
    ctxFilter: "sepia(0.45) contrast(1.12) brightness(0.98) saturate(0.92)",
    vignette: "rgba(28, 25, 23, 0.42)",
  },
  {
    id: "noir",
    label: "Noir B&W",
    emoji: "🖤",
    ctxFilter: "grayscale(1) contrast(1.25) brightness(1.02)",
    vignette: "rgba(0, 0, 0, 0.42)",
  },
  {
    id: "neon",
    label: "Neon",
    emoji: "🌆",
    ctxFilter: "contrast(1.18) saturate(1.55) brightness(1.02)",
    neonOverlay: true,
  },
  {
    id: "sparkle",
    label: "Sparkle",
    emoji: "🌟",
    ctxFilter: "brightness(1.08) contrast(1.05) saturate(1.18)",
    tint: "rgba(255, 228, 230, 0.08)",
    ambient: "sparkle",
  },
  {
    id: "love-hearts",
    label: "Love",
    emoji: "🫶",
    ctxFilter: "brightness(1.07) contrast(1.04) saturate(1.18)",
    tint: "rgba(244, 63, 94, 0.1)",
    ambient: "hearts",
  },
];

const HEART_COLORS = ["#f43f5e", "#ec4899", "#fb7185", "#fda4af", "#e11d48"];
const SPARKLE_COLORS = ["#fef08a", "#ffffff", "#fbcfe8", "#fde68a"];

function dist(a, b) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.hypot(dx, dy);
}

function isFingerExtended(lm, tipIdx, pipIdx) {
  return lm[tipIdx].y < lm[pipIdx].y - 0.025;
}

function isFingerCurled(lm, tipIdx, pipIdx) {
  return lm[tipIdx].y > lm[pipIdx].y;
}

// Detect hand gestures from MediaPipe hand landmarks (up to 2 hands)
export function detectHandGesture(landmarksList = []) {
  if (!landmarksList || landmarksList.length === 0) return null;

  // 1) Two-hand heart gesture (🫶): index tips close + thumb tips close + index above thumbs
  if (landmarksList.length >= 2) {
    const h1 = landmarksList[0];
    const h2 = landmarksList[1];

    const thumbDist = dist(h1[4], h2[4]);
    const indexDist = dist(h1[8], h2[8]);
    const avgIndexY = (h1[8].y + h2[8].y) / 2;
    const avgThumbY = (h1[4].y + h2[4].y) / 2;
    const verticalGap = avgThumbY - avgIndexY;

    if (
      thumbDist < 0.14 &&
      indexDist < 0.15 &&
      verticalGap > 0.04 &&
      verticalGap < 0.42
    ) {
      return "heart";
    }
  }

  // 2) Single-hand gestures
  for (const lm of landmarksList) {
    const indexUp = isFingerExtended(lm, 8, 6);
    const middleUp = isFingerExtended(lm, 12, 10);
    const ringCurled = isFingerCurled(lm, 16, 14);
    const pinkyCurled = isFingerCurled(lm, 20, 18);

    // Peace sign (✌️) -> Sparkles
    if (indexUp && middleUp && ringCurled && pinkyCurled) {
      return "sparkle";
    }

    // Thumbs up (👍) -> Hearts/Likes
    const indexCurled = isFingerCurled(lm, 8, 6);
    const middleCurled = isFingerCurled(lm, 12, 10);
    const thumbUp = lm[4].y < lm[3].y && lm[4].y < lm[2].y - 0.05;
    if (thumbUp && indexCurled && middleCurled && ringCurled && pinkyCurled) {
      return "thumbsup";
    }
  }

  return null;
}

function drawHeart(ctx, x, y, size, color, alpha, rotation = 0) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.rotate(rotation);
  ctx.fillStyle = color;

  const s = size * 0.5;
  ctx.beginPath();
  ctx.moveTo(0, s * 0.4);
  ctx.bezierCurveTo(-s, -s * 0.4, -s * 1.15, -s * 1.25, -s * 0.45, -s * 1.25);
  ctx.bezierCurveTo(-s * 0.15, -s * 1.25, 0, -s * 0.9, 0, -s * 0.72);
  ctx.bezierCurveTo(0, -s * 0.9, s * 0.15, -s * 1.25, s * 0.45, -s * 1.25);
  ctx.bezierCurveTo(s * 1.15, -s * 1.25, s, -s * 0.4, 0, s * 0.4);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawSparkle(ctx, x, y, size, color, alpha) {
  ctx.save();
  ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
  ctx.translate(x, y);
  ctx.fillStyle = color;

  ctx.beginPath();
  for (let i = 0; i < 4; i++) {
    ctx.rotate(Math.PI / 2);
    ctx.moveTo(0, -size);
    ctx.quadraticCurveTo(size * 0.2, -size * 0.2, size, 0);
    ctx.quadraticCurveTo(size * 0.2, size * 0.2, 0, size);
    ctx.quadraticCurveTo(-size * 0.2, size * 0.2, -size, 0);
    ctx.quadraticCurveTo(-size * 0.2, -size * 0.2, 0, -size);
  }
  ctx.fill();
  ctx.restore();
}

function createBurstParticles(type, width, height) {
  const count = type === "heart" ? 16 : type === "sparkle" ? 14 : 10;
  const particles = [];

  for (let i = 0; i < count; i++) {
    const isHeart = type === "heart" || type === "thumbsup";
    particles.push({
      kind: isHeart ? "heart" : "sparkle",
      x: width * (0.18 + Math.random() * 0.64),
      y: height * (0.52 + Math.random() * 0.35),
      vx: (Math.random() - 0.5) * 1.4,
      vy: -(1.6 + Math.random() * 2.6),
      size:
        type === "heart"
          ? 24 + Math.random() * 28
          : type === "thumbsup"
          ? 20 + Math.random() * 20
          : 12 + Math.random() * 16,
      color:
        type === "heart"
          ? HEART_COLORS[i % HEART_COLORS.length]
          : type === "thumbsup"
          ? i % 2 === 0
            ? "#fbbf24"
            : "#f43f5e"
          : SPARKLE_COLORS[i % SPARKLE_COLORS.length],
      alpha: 1,
      life: 0,
      maxLife: 70 + Math.random() * 45,
      swayOffset: Math.random() * Math.PI * 2,
      rotation: (Math.random() - 0.5) * 0.45,
    });
  }

  return particles;
}

// Lazy singleton loader for MediaPipe HandLandmarker
let handLandmarkerPromise = null;

async function getHandLandmarker() {
  if (!handLandmarkerPromise) {
    handLandmarkerPromise = (async () => {
      const { FilesetResolver, HandLandmarker } = await import(
        "@mediapipe/tasks-vision"
      );
      const vision = await FilesetResolver.forVisionTasks(
        "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@latest/wasm"
      );
      return HandLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath:
            "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
          delegate: "GPU",
        },
        runningMode: "VIDEO",
        numHands: 2,
      });
    })().catch((err) => {
      handLandmarkerPromise = null;
      throw err;
    });
  }
  return handLandmarkerPromise;
}

export function createVideoEffectsPipeline({
  sourceStream,
  initialFilterId = "normal",
  onGestureDetected,
}) {
  const video = document.createElement("video");
  video.srcObject = sourceStream;
  video.muted = true;
  video.playsInline = true;
  video.autoplay = true;

  const canvas = document.createElement("canvas");
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext("2d");

  let activeFilter =
    VIDEO_FILTERS.find((f) => f.id === initialFilterId) || VIDEO_FILTERS[0];
  let gesturesEnabled = true;
  let destroyed = false;
  let rafId = null;
  let particles = [];
  let ambientTick = 0;
  let lastGestureTime = 0;
  let lastDetectTime = 0;
  let handLandmarker = null;
  let lastVideoTime = -1;

  // Ambient sparkles seed positions (normalized 0..1)
  const ambientSpots = Array.from({ length: 14 }, (_, i) => ({
    x: 0.08 + ((i * 37) % 84) / 100,
    y: 0.08 + ((i * 53) % 84) / 100,
    phase: i * 0.9,
    size: 8 + (i % 4) * 4,
  }));

  video.onloadedmetadata = () => {
    if (video.videoWidth && video.videoHeight) {
      const scale = Math.min(1, 720 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
    }
    video.play().catch(() => {});
  };

  // Lazy-load AI hand tracker (non-blocking — video call works even if CDN is unreachable)
  getHandLandmarker()
    .then((tracker) => {
      if (!destroyed) handLandmarker = tracker;
    })
    .catch((err) => {
      console.log("Hand gesture model unavailable:", err?.message || err);
    });

  const triggerBurst = (type = "heart") => {
    if (particles.length > 90) {
      particles = particles.slice(-60);
    }
    particles.push(...createBurstParticles(type, canvas.width, canvas.height));
  };

  const renderFrame = (now) => {
    if (destroyed) return;

    const w = canvas.width;
    const h = canvas.height;
    ambientTick += 0.04;

    if (video.readyState >= 2) {
      ctx.save();
      ctx.filter = activeFilter.ctxFilter || "none";
      ctx.drawImage(video, 0, 0, w, h);
      ctx.restore();

      // Soft bloom pass for beauty / dreamy filters
      if (activeFilter.bloom) {
        ctx.save();
        ctx.globalAlpha = 0.22;
        ctx.filter = "blur(8px) brightness(1.18)";
        ctx.drawImage(video, 0, 0, w, h);
        ctx.restore();
      }

      // Color tint overlay
      if (activeFilter.tint) {
        ctx.fillStyle = activeFilter.tint;
        ctx.fillRect(0, 0, w, h);
      }

      // Neon dual gradient overlay
      if (activeFilter.neonOverlay) {
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, "rgba(236, 72, 153, 0.2)");
        grad.addColorStop(1, "rgba(34, 211, 238, 0.2)");
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);
      }

      // Vignette overlay
      if (activeFilter.vignette) {
        const rad = ctx.createRadialGradient(
          w / 2,
          h / 2,
          Math.min(w, h) * 0.28,
          w / 2,
          h / 2,
          Math.max(w, h) * 0.72
        );
        rad.addColorStop(0, "rgba(0,0,0,0)");
        rad.addColorStop(1, activeFilter.vignette);
        ctx.fillStyle = rad;
        ctx.fillRect(0, 0, w, h);
      }

      // Ambient animated filter overlays
      if (activeFilter.ambient === "sparkle") {
        ambientSpots.forEach((spot) => {
          const twinkle = 0.35 + 0.65 * Math.abs(Math.sin(ambientTick + spot.phase));
          drawSparkle(
            ctx,
            spot.x * w,
            spot.y * h,
            spot.size * (0.7 + twinkle * 0.5),
            "#fef08a",
            twinkle * 0.85
          );
        });
      } else if (activeFilter.ambient === "hearts" && Math.random() < 0.08) {
        particles.push({
          kind: "heart",
          x: Math.random() * w,
          y: h + 12,
          vx: (Math.random() - 0.5) * 0.8,
          vy: -(1.1 + Math.random() * 1.3),
          size: 14 + Math.random() * 14,
          color: HEART_COLORS[Math.floor(Math.random() * HEART_COLORS.length)],
          alpha: 0.9,
          life: 0,
          maxLife: 130,
          swayOffset: Math.random() * Math.PI * 2,
          rotation: (Math.random() - 0.5) * 0.35,
        });
      }

      // Hand gesture detection every ~120ms for smooth FPS
      if (
        gesturesEnabled &&
        handLandmarker &&
        now - lastDetectTime > 120 &&
        video.currentTime !== lastVideoTime
      ) {
        lastDetectTime = now;
        lastVideoTime = video.currentTime;
        try {
          const results = handLandmarker.detectForVideo(video, now);
          const gesture = detectHandGesture(results?.landmarks);
          if (gesture && now - lastGestureTime > 900) {
            lastGestureTime = now;
            triggerBurst(gesture);
            onGestureDetected?.(gesture);
          }
        } catch {
          // Skip transient frame error safely
        }
      }
    } else {
      ctx.fillStyle = "#0f172a";
      ctx.fillRect(0, 0, w, h);
    }

    // Update & render floating hearts / sparkles on canvas
    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.life += 1;
      p.x += p.vx + Math.sin(p.life * 0.1 + p.swayOffset) * 0.8;
      p.y += p.vy;
      p.alpha = 1 - p.life / p.maxLife;

      if (p.life >= p.maxLife || p.alpha <= 0) {
        particles.splice(i, 1);
        continue;
      }

      const popScale = p.life < 10 ? 0.5 + (p.life / 10) * 0.6 : 1;
      if (p.kind === "heart") {
        drawHeart(ctx, p.x, p.y, p.size * popScale, p.color, p.alpha, p.rotation);
      } else {
        drawSparkle(ctx, p.x, p.y, p.size * popScale, p.color, p.alpha);
      }
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);

  const canvasStream = canvas.captureStream(30);
  const outputStream = new MediaStream();

  const canvasVideoTrack = canvasStream.getVideoTracks()[0];
  if (canvasVideoTrack) outputStream.addTrack(canvasVideoTrack);

  sourceStream.getAudioTracks().forEach((track) => outputStream.addTrack(track));

  return {
    stream: outputStream,
    updateSourceStream(newSourceStream) {
      if (destroyed || !newSourceStream) return;
      video.srcObject = newSourceStream;
      video.play().catch(() => {});
    },
    setFilter(filterId) {
      activeFilter =
        VIDEO_FILTERS.find((f) => f.id === filterId) || VIDEO_FILTERS[0];
    },
    setGesturesEnabled(enabled) {
      gesturesEnabled = Boolean(enabled);
    },
    triggerBurst,
    destroy() {
      destroyed = true;
      if (rafId) cancelAnimationFrame(rafId);
      canvasStream.getTracks().forEach((t) => t.stop());
      video.srcObject = null;
      particles = [];
    },
  };
}
