import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import {
  FaArrowDown,
  FaArrowLeft,
  FaArrowRight,
  FaArrowUp,
  FaBolt,
  FaCamera,
  FaExchangeAlt,
  FaGamepad,
  FaHeart,
  FaPlay,
  FaRedo,
  FaTimes,
  FaTrophy,
  FaUserFriends,
  FaVolumeMute,
  FaVolumeUp,
} from "react-icons/fa";
import dp from "../assets/dp.png";
import { setGameRequest } from "../store/reducer/UserSlice";
import { drawSubwayCharacter, processPhotoToAvatar } from "../utils/avatarBuilder";

const GOAL_METERS = 600;
const INITIAL_GAP = 26;

// Lightweight Web Audio synth for zero-dependency game SFX
function playGameSfx(type, muted) {
  if (muted) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (type === "heart") {
      osc.type = "sine";
      osc.frequency.setValueAtTime(680, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(1040, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } else if (type === "jump") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(240, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(520, ctx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.07, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.16);
    } else if (type === "stumble") {
      osc.type = "sawtooth";
      osc.frequency.setValueAtTime(190, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(85, ctx.currentTime + 0.22);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.24);
    } else if (type === "caught") {
      osc.type = "square";
      osc.frequency.setValueAtTime(520, ctx.currentTime);
      osc.frequency.setValueAtTime(420, ctx.currentTime + 0.12);
      osc.frequency.setValueAtTime(660, ctx.currentTime + 0.24);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.42);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.42);
    } else if (type === "win") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(523, ctx.currentTime);
      osc.frequency.setValueAtTime(659, ctx.currentTime + 0.1);
      osc.frequency.setValueAtTime(784, ctx.currentTime + 0.2);
      osc.frequency.setValueAtTime(1046, ctx.currentTime + 0.3);
      gain.gain.setValueAtTime(0.09, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.5);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.5);
    }
    osc.onended = () => ctx.close();
  } catch {
    // Ignore audio context blocks
  }
}

function loadImgFromSrc(src) {
  if (!src) return null;
  const img = new Image();
  if (!src.startsWith("data:") && !src.startsWith("blob:")) {
    img.crossOrigin = "anonymous";
  }
  img.src = src;
  return img;
}

const ChaseGameModal = () => {
  const { gameRequest, userData, socket } = useSelector((state) => state.user);
  const dispatch = useDispatch();

  const currentUser = userData?.user || userData;
  const myId = currentUser?._id ? String(currentUser._id) : "";
  const myName = currentUser?.name || currentUser?.username || "You";
  const friend = gameRequest?.user || null;
  const friendId = friend?._id ? String(friend._id) : "";
  const friendName = friend?.name || friend?.username || "Friend";
  const incomingInvite = gameRequest?.incomingInvite || null;

  // Stage: "lobby" | "waiting" | "playing" | "gameover"
  const [stage, setStage] = useState("lobby");
  const [isMultiplayer, setIsMultiplayer] = useState(false);

  // "boy" means Ladka runs & Ladki chases; "girl" means Ladki runs & Ladka chases
  const [runnerGender, setRunnerGender] = useState("boy");
  // My role: "runner" | "chaser"
  const [myRole, setMyRole] = useState("runner");

  const [boyPhoto, setBoyPhoto] = useState("");
  const [girlPhoto, setGirlPhoto] = useState("");
  const [processingSlot, setProcessingSlot] = useState("");
  const [muted, setMuted] = useState(false);
  const [statusBanner, setStatusBanner] = useState("");

  // Live HUD state
  const [hud, setHud] = useState({
    distance: 0,
    gap: INITIAL_GAP,
    hearts: 0,
    boostActive: false,
    dashCooldown: 0,
    trapCooldown: 0,
  });
  const [resultInfo, setResultInfo] = useState(null);

  const canvasRef = useRef(null);
  const animFrameRef = useRef(null);
  const gameIdRef = useRef("");
  const touchStartRef = useRef(null);
  const boyImgRef = useRef(null);
  const girlImgRef = useRef(null);
  const mutedRef = useRef(muted);

  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Mutable high-FPS world state
  const worldRef = useRef({
    running: false,
    distance: 0,
    speed: 22, // meters/sec
    gap: INITIAL_GAP,
    hearts: 0,
    runnerLane: 1, // 0, 1, 2
    runnerVisualLane: 1,
    runnerJumpV: 0,
    runnerJumpY: 0,
    runnerSlideUntil: 0,
    runnerStumbleUntil: 0,
    runnerBoostUntil: 0,
    chaserLane: 1,
    chaserVisualLane: 1,
    chaserJumpV: 0,
    chaserJumpY: 0,
    chaserBoostUntil: 0,
    dashReadyAt: 0,
    trapReadyAt: 0,
    aiNextDecisionAt: 0,
    lastSpawnZ: 120,
    obstacles: [], // { id, lane, z, kind: 'train'|'hurdle'|'highbar'|'trap'|'heart'|'boost', hit?: boolean }
    nextObsId: 1,
    lastSyncSentAt: 0,
    phase: 0,
    particles: [],
  });

  // Sync image objects for canvas rendering whenever photo strings change
  useEffect(() => {
    boyImgRef.current = loadImgFromSrc(boyPhoto);
  }, [boyPhoto]);

  useEffect(() => {
    girlImgRef.current = loadImgFromSrc(girlPhoto);
  }, [girlPhoto]);

  // Initialize default avatars cleanly from invite or profile photos
  useEffect(() => {
    if (!gameRequest) return;

    if (incomingInvite) {
      const invRunnerGender =
        incomingInvite.runnerGender === "girl" ? "girl" : "boy";
      setRunnerGender(invRunnerGender);
      // Inviter took inviterRole, so receiver takes opposite role
      setMyRole(incomingInvite.inviterRole === "chaser" ? "runner" : "chaser");
      if (incomingInvite.boyPhoto) setBoyPhoto(incomingInvite.boyPhoto);
      if (incomingInvite.girlPhoto) setGirlPhoto(incomingInvite.girlPhoto);
      gameIdRef.current = incomingInvite.gameId || `g-${Date.now()}`;
      setStage("lobby");
      setStatusBanner(`${friendName} challenged you to Metro Chase!`);
      return;
    }

    setStage("lobby");
    setIsMultiplayer(false);
    setResultInfo(null);
    setStatusBanner("");
    gameIdRef.current = `g-${Date.now()}`;

    // Auto-fill cropped profile photos into Boy / Girl character slots cleanly
    let active = true;
    const initProfiles = async () => {
      try {
        const myIsBoy =
          (myRole === "runner" && runnerGender === "boy") ||
          (myRole === "chaser" && runnerGender === "girl");

        const mySrc = currentUser?.image || "";
        const peerSrc = friend?.image || "";

        const [myProcessed, peerProcessed] = await Promise.all([
          mySrc ? processPhotoToAvatar(mySrc).catch(() => mySrc) : Promise.resolve(""),
          peerSrc
            ? processPhotoToAvatar(peerSrc).catch(() => peerSrc)
            : Promise.resolve(""),
        ]);

        if (!active) return;
        if (myIsBoy) {
          if (myProcessed && !boyPhoto) setBoyPhoto(myProcessed);
          if (peerProcessed && !girlPhoto) setGirlPhoto(peerProcessed);
        } else {
          if (peerProcessed && !boyPhoto) setBoyPhoto(peerProcessed);
          if (myProcessed && !girlPhoto) setGirlPhoto(myProcessed);
        }
      } catch {
        // Keep defaults
      }
    };
    initProfiles();
    return () => {
      active = false;
    };
    // Run only when modal opens for a new request
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameRequest]);

  const handleUploadCharacterPhoto = async (targetGender, file) => {
    if (!file) return;
    setProcessingSlot(targetGender);
    try {
      const avatarData = await processPhotoToAvatar(file);
      if (avatarData) {
        if (targetGender === "boy") {
          setBoyPhoto(avatarData);
        } else {
          setGirlPhoto(avatarData);
        }
        if (isMultiplayer && socket && friendId) {
          socket.emit("game:avatar", {
            to: friendId,
            gender: targetGender,
            photo: avatarData,
          });
        }
      }
    } catch (err) {
      console.log("Avatar upload error:", err);
    } finally {
      setProcessingSlot("");
    }
  };

  const resetWorld = useCallback(() => {
    const w = worldRef.current;
    w.running = true;
    w.distance = 0;
    w.speed = 23;
    w.gap = INITIAL_GAP;
    w.hearts = 0;
    w.runnerLane = 1;
    w.runnerVisualLane = 1;
    w.runnerJumpV = 0;
    w.runnerJumpY = 0;
    w.runnerSlideUntil = 0;
    w.runnerStumbleUntil = 0;
    w.runnerBoostUntil = 0;
    w.chaserLane = 1;
    w.chaserVisualLane = 1;
    w.chaserJumpV = 0;
    w.chaserJumpY = 0;
    w.chaserBoostUntil = 0;
    w.dashReadyAt = 0;
    w.trapReadyAt = 0;
    w.aiNextDecisionAt = 0;
    w.lastSpawnZ = 100;
    w.obstacles = [
      { id: 1, lane: 1, z: 75, kind: "heart" },
      { id: 2, lane: 0, z: 105, kind: "hurdle" },
      { id: 3, lane: 2, z: 135, kind: "train" },
    ];
    w.nextObsId = 4;
    w.lastSyncSentAt = 0;
    w.phase = 0;
    w.particles = [];

    setHud({
      distance: 0,
      gap: INITIAL_GAP,
      hearts: 0,
      boostActive: false,
      dashCooldown: 0,
      trapCooldown: 0,
    });
    setResultInfo(null);
  }, []);

  const finishMatch = useCallback(
    (winnerRole, reasonText, notifyPeer = true) => {
      const w = worldRef.current;
      if (!w.running) return;
      w.running = false;
      const finalDist = Math.round(w.distance);
      const finalHearts = w.hearts;

      const runnerWon = winnerRole === "runner";
      playGameSfx(
        winnerRole === "chaser" ? "caught" : "win",
        mutedRef.current
      );

      setResultInfo({
        winnerRole,
        runnerWon,
        distance: finalDist,
        hearts: finalHearts,
        reason: reasonText,
      });
      setStage("gameover");

      if (notifyPeer && isMultiplayer && socket && friendId) {
        socket.emit("game:action", {
          to: friendId,
          type: "gameover",
          winnerRole,
          reason: reasonText,
          distance: finalDist,
          hearts: finalHearts,
        });
      }
    },
    [friendId, isMultiplayer, socket]
  );

  // Player controls (works identically via Touch Swipe, Buttons, or Keyboard)
  const triggerMove = useCallback(
    (dir) => {
      const w = worldRef.current;
      if (!w.running) return;
      const now = performance.now();

      const applyLocalOrEmit = (role, action) => {
        if (role === "runner") {
          if (action === "left") w.runnerLane = Math.max(0, w.runnerLane - 1);
          if (action === "right") w.runnerLane = Math.min(2, w.runnerLane + 1);
          if (action === "jump" && w.runnerJumpY <= 2) {
            w.runnerJumpV = 420;
            w.runnerSlideUntil = 0;
            playGameSfx("jump", mutedRef.current);
          }
          if (action === "slide") {
            w.runnerSlideUntil = now + 680;
            if (w.runnerJumpY > 0) w.runnerJumpV = -460;
          }
        } else {
          if (action === "left") w.chaserLane = Math.max(0, w.chaserLane - 1);
          if (action === "right") w.chaserLane = Math.min(2, w.chaserLane + 1);
          if (action === "jump" && w.chaserJumpY <= 2) {
            w.chaserJumpV = 400;
            playGameSfx("jump", mutedRef.current);
          }
          if (action === "dash" && now >= w.dashReadyAt) {
            w.dashReadyAt = now + 4200;
            w.chaserBoostUntil = now + 1300;
            if (!isMultiplayer) {
              // Solo mode: local chaser dash directly closes gap
              if (Math.abs(w.chaserLane - w.runnerLane) <= 1) {
                w.gap = Math.max(0, w.gap - 5.2);
              }
            }
            playGameSfx("heart", mutedRef.current);
          }
          if (action === "trap" && now >= w.trapReadyAt) {
            w.trapReadyAt = now + 4500;
            if (!isMultiplayer) {
              w.obstacles.push({
                id: w.nextObsId++,
                lane: w.chaserLane,
                z: 88,
                kind: "trap",
              });
            }
            playGameSfx("stumble", mutedRef.current);
          }
        }

        if (isMultiplayer && socket && friendId) {
          socket.emit("game:action", {
            to: friendId,
            type: "input",
            role,
            action,
            lane: role === "runner" ? w.runnerLane : w.chaserLane,
          });
        }
      };

      applyLocalOrEmit(myRole, dir);
    },
    [friendId, isMultiplayer, myRole, socket]
  );

  // Keyboard bindings
  useEffect(() => {
    if (stage !== "playing") return;
    const onKeyDown = (e) => {
      if (["ArrowLeft", "a", "A"].includes(e.key)) {
        e.preventDefault();
        triggerMove("left");
      } else if (["ArrowRight", "d", "D"].includes(e.key)) {
        e.preventDefault();
        triggerMove("right");
      } else if (["ArrowUp", "w", "W"].includes(e.key)) {
        e.preventDefault();
        triggerMove("jump");
      } else if (["ArrowDown", "s", "S"].includes(e.key)) {
        e.preventDefault();
        triggerMove("slide");
      } else if (e.key === " " && myRole === "chaser") {
        e.preventDefault();
        triggerMove("dash");
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [myRole, stage, triggerMove]);

  // Socket event listeners for 2-player live play
  useEffect(() => {
    if (!socket || !gameRequest) return;

    const onAccept = ({ from, runnerGender: g, boyPhoto: bp, girlPhoto: gp }) => {
      if (String(from) !== friendId) return;
      if (g) setRunnerGender(g);
      if (bp) setBoyPhoto(bp);
      if (gp) setGirlPhoto(gp);
      setIsMultiplayer(true);
      resetWorld();
      setStage("playing");
    };

    const onDecline = ({ from }) => {
      if (String(from) !== friendId) return;
      setStage("lobby");
      setStatusBanner(`${friendName} declined right now — you can Play Solo!`);
    };

    const onAvatar = ({ from, gender, photo }) => {
      if (String(from) !== friendId || !photo) return;
      if (gender === "boy") setBoyPhoto(photo);
      if (gender === "girl") setGirlPhoto(photo);
    };

    const onSync = (payload) => {
      if (String(payload.from) !== friendId) return;
      const w = worldRef.current;
      if (!w.running) return;
      // Chaser receives Runner's authoritative world snapshot smoothly
      if (myRole === "chaser") {
        w.distance = payload.distance ?? w.distance;
        w.speed = payload.speed ?? w.speed;
        w.gap = payload.gap ?? w.gap;
        w.hearts = payload.hearts ?? w.hearts;
        w.runnerLane = payload.runnerLane ?? w.runnerLane;
        w.runnerJumpY = payload.runnerJumpY ?? w.runnerJumpY;
        w.runnerSlideUntil = payload.runnerSlideUntil ? performance.now() + 300 : 0;
        w.runnerStumbleUntil = payload.runnerStumbleUntil ? performance.now() + 350 : 0;
        w.runnerBoostUntil = payload.runnerBoostUntil ? performance.now() + 500 : 0;
        if (Array.isArray(payload.obstacles)) {
          w.obstacles = payload.obstacles;
        }
      }
    };

    const onAction = (payload) => {
      if (String(payload.from) !== friendId) return;
      const w = worldRef.current;
      const now = performance.now();

      if (payload.type === "input") {
        if (payload.role === "chaser") {
          if (payload.action === "left") w.chaserLane = Math.max(0, w.chaserLane - 1);
          if (payload.action === "right") w.chaserLane = Math.min(2, w.chaserLane + 1);
          if (payload.action === "jump" && w.chaserJumpY <= 2) w.chaserJumpV = 400;
          if (payload.action === "dash") {
            w.chaserBoostUntil = now + 1300;
            if (myRole === "runner" && Math.abs(w.chaserLane - w.runnerLane) <= 1) {
              w.gap = Math.max(0, w.gap - 5.2);
              playGameSfx("stumble", mutedRef.current);
            }
          }
          if (payload.action === "trap" && myRole === "runner") {
            w.obstacles.push({
              id: w.nextObsId++,
              lane: typeof payload.lane === "number" ? payload.lane : w.chaserLane,
              z: 92,
              kind: "trap",
            });
          }
        } else if (payload.role === "runner") {
          if (payload.action === "left") w.runnerLane = Math.max(0, w.runnerLane - 1);
          if (payload.action === "right") w.runnerLane = Math.min(2, w.runnerLane + 1);
        }
      } else if (payload.type === "gameover") {
        finishMatch(payload.winnerRole, payload.reason, false);
      } else if (payload.type === "rematch") {
        if (payload.runnerGender) setRunnerGender(payload.runnerGender);
        if (typeof payload.swapRoles === "boolean" && payload.swapRoles) {
          setMyRole((prev) => (prev === "runner" ? "chaser" : "runner"));
        }
        resetWorld();
        setStage("playing");
      }
    };

    const onLeave = ({ from }) => {
      if (String(from) !== friendId) return;
      if (worldRef.current.running) {
        worldRef.current.running = false;
        setStage("lobby");
        setIsMultiplayer(false);
        setStatusBanner(`${friendName} left the game.`);
      }
    };

    socket.on("game:accept", onAccept);
    socket.on("game:decline", onDecline);
    socket.on("game:avatar", onAvatar);
    socket.on("game:sync", onSync);
    socket.on("game:action", onAction);
    socket.on("game:leave", onLeave);

    return () => {
      socket.off("game:accept", onAccept);
      socket.off("game:decline", onDecline);
      socket.off("game:avatar", onAvatar);
      socket.off("game:sync", onSync);
      socket.off("game:action", onAction);
      socket.off("game:leave", onLeave);
    };
  }, [finishMatch, friendId, friendName, gameRequest, myRole, resetWorld, socket]);

  // Main 60fps 3D-Perspective Subway Chase Game Loop
  useEffect(() => {
    if (stage !== "playing") {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");

    let lastTime = performance.now();
    let lastHudUpdate = 0;

    const isRunnerHost = !isMultiplayer || myRole === "runner";

    const spawnObstaclePattern = (w) => {
      const r = Math.random();
      const baseZ = 148;
      if (r < 0.28) {
        // Subway train on 1 lane + hearts on another lane
        const trainLane = Math.floor(Math.random() * 3);
        const coinLane = (trainLane + 1) % 3;
        w.obstacles.push({ id: w.nextObsId++, lane: trainLane, z: baseZ, kind: "train" });
        w.obstacles.push({ id: w.nextObsId++, lane: coinLane, z: baseZ - 4, kind: "heart" });
        w.obstacles.push({ id: w.nextObsId++, lane: coinLane, z: baseZ + 6, kind: "heart" });
      } else if (r < 0.52) {
        // Jumpable barrier + collectible
        const l1 = Math.floor(Math.random() * 3);
        const l2 = (l1 + 2) % 3;
        w.obstacles.push({ id: w.nextObsId++, lane: l1, z: baseZ, kind: "hurdle" });
        w.obstacles.push({ id: w.nextObsId++, lane: l2, z: baseZ, kind: "heart" });
      } else if (r < 0.72) {
        // Overhead highbar (slide under!)
        const l1 = Math.floor(Math.random() * 3);
        w.obstacles.push({ id: w.nextObsId++, lane: l1, z: baseZ, kind: "highbar" });
        w.obstacles.push({ id: w.nextObsId++, lane: l1, z: baseZ + 2, kind: "heart" });
      } else if (r < 0.88) {
        // Double train forcing crisp lane switch
        const safeLane = Math.floor(Math.random() * 3);
        for (let l = 0; l < 3; l++) {
          if (l !== safeLane) {
            w.obstacles.push({ id: w.nextObsId++, lane: l, z: baseZ, kind: "train" });
          } else {
            w.obstacles.push({ id: w.nextObsId++, lane: l, z: baseZ, kind: "heart" });
          }
        }
      } else {
        // Turbo lightning boost + heart trail
        const lane = Math.floor(Math.random() * 3);
        w.obstacles.push({ id: w.nextObsId++, lane, z: baseZ, kind: "boost" });
      }
    };

    const tick = (now) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const w = worldRef.current;
      if (!w.running) return;

      // Update physics smoothly
      const runnerBoosted = now < w.runnerBoostUntil;
      const runnerStumbled = now < w.runnerStumbleUntil;
      const chaserBoosted = now < w.chaserBoostUntil;
      const effectiveSpeed = runnerBoosted
        ? w.speed * 1.42
        : runnerStumbled
        ? w.speed * 0.68
        : w.speed;

      w.phase += dt * (runnerBoosted ? 18 : 13);

      // Smooth lane interpolation
      w.runnerVisualLane += (w.runnerLane - w.runnerVisualLane) * Math.min(1, dt * 16);
      w.chaserVisualLane += (w.chaserLane - w.chaserVisualLane) * Math.min(1, dt * 14);

      // Jump gravity
      if (w.runnerJumpY > 0 || w.runnerJumpV > 0) {
        w.runnerJumpY += w.runnerJumpV * dt;
        w.runnerJumpV -= 1250 * dt;
        if (w.runnerJumpY <= 0) {
          w.runnerJumpY = 0;
          w.runnerJumpV = 0;
        }
      }
      if (w.chaserJumpY > 0 || w.chaserJumpV > 0) {
        w.chaserJumpY += w.chaserJumpV * dt;
        w.chaserJumpV -= 1250 * dt;
        if (w.chaserJumpY <= 0) {
          w.chaserJumpY = 0;
          w.chaserJumpV = 0;
        }
      }

      // Authoritative obstacle & collision step (Runner host or Solo)
      if (isRunnerHost) {
        w.distance += effectiveSpeed * dt * 0.72;
        w.speed = Math.min(37, 23 + w.distance * 0.022);

        // Solo AI opponent automation
        if (!isMultiplayer) {
          if (myRole === "runner") {
            // AI Chaser smartly tracks Runner & hops hurdles
            if (now > w.aiNextDecisionAt) {
              w.aiNextDecisionAt = now + 260;
              if (w.chaserLane < w.runnerLane) w.chaserLane++;
              else if (w.chaserLane > w.runnerLane) w.chaserLane--;
            }
            // Slowly creeps closer if Runner is in same lane without boost
            if (w.chaserLane === w.runnerLane && !runnerBoosted) {
              w.gap = Math.max(0, w.gap - dt * 1.15);
            }
          } else {
            // User is Chaser -> AI Runner dodges trains cleanly unless user traps/dashes well!
            if (now > w.aiNextDecisionAt) {
              w.aiNextDecisionAt = now + 220;
              const danger = w.obstacles.find(
                (o) =>
                  o.lane === w.runnerLane &&
                  o.z > 12 &&
                  o.z < 46 &&
                  o.kind !== "heart" &&
                  o.kind !== "boost"
              );
              if (danger) {
                if (danger.kind === "hurdle" || danger.kind === "trap") {
                  if (w.runnerJumpY <= 2) w.runnerJumpV = 420;
                } else if (danger.kind === "highbar") {
                  w.runnerSlideUntil = now + 650;
                } else {
                  const safeLanes = [0, 1, 2].filter(
                    (l) =>
                      !w.obstacles.some(
                        (o) => o.lane === l && o.z > 8 && o.z < 48 && o.kind === "train"
                      )
                  );
                  if (safeLanes.length > 0) {
                    w.runnerLane = safeLanes[Math.floor(Math.random() * safeLanes.length)];
                  }
                }
              }
            }
            if (w.chaserLane === w.runnerLane) {
              w.gap = Math.max(0, w.gap - dt * (chaserBoosted ? 5.2 : 1.55));
            }
          }
        } else {
          // 2P Live mode: matching Runner's lane gives slipstream catch speed!
          if (w.chaserLane === w.runnerLane && !runnerBoosted) {
            w.gap = Math.max(0, w.gap - dt * (chaserBoosted ? 4.5 : 1.3));
          }
        }

        // Gradually recover tiny gap if Runner sprints cleanly without hits
        if (!runnerStumbled && w.chaserLane !== w.runnerLane) {
          w.gap = Math.min(INITIAL_GAP + 6, w.gap + dt * 0.45);
        }

        // Spawn obstacles
        const maxZ = w.obstacles.reduce((m, o) => Math.max(m, o.z), 0);
        if (maxZ < 118) {
          spawnObstaclePattern(w);
        }

        // Move obstacles & detect Runner collisions
        const isSliding = now < w.runnerSlideUntil;
        const remaining = [];
        for (const obs of w.obstacles) {
          obs.z -= effectiveSpeed * dt;
          if (!obs.hit && obs.z <= 18 && obs.z >= 10 && obs.lane === w.runnerLane) {
            if (obs.kind === "heart") {
              obs.hit = true;
              w.hearts += 1;
              w.gap = Math.min(INITIAL_GAP + 6, w.gap + 1.1);
              playGameSfx("heart", mutedRef.current);
              for (let p = 0; p < 6; p++) {
                w.particles.push({
                  x: (w.runnerVisualLane - 1) * 85,
                  y: -60,
                  vx: (Math.random() - 0.5) * 120,
                  vy: -80 - Math.random() * 80,
                  life: 0.45,
                  color: "#fb7185",
                });
              }
            } else if (obs.kind === "boost") {
              obs.hit = true;
              w.runnerBoostUntil = now + 3200;
              w.gap = Math.min(INITIAL_GAP + 8, w.gap + 5.0);
              playGameSfx("win", mutedRef.current);
            } else if (obs.kind === "train") {
              obs.hit = true;
              w.gap = 0;
              finishMatch("chaser", "Metro train hit! Chaser caught up!");
              return;
            } else if (obs.kind === "hurdle" || obs.kind === "trap") {
              if (w.runnerJumpY < 34) {
                obs.hit = true;
                w.runnerStumbleUntil = now + 900;
                w.gap = Math.max(0, w.gap - 9.5);
                playGameSfx("stumble", mutedRef.current);
              }
            } else if (obs.kind === "highbar") {
              if (!isSliding) {
                obs.hit = true;
                w.runnerStumbleUntil = now + 900;
                w.gap = Math.max(0, w.gap - 9.5);
                playGameSfx("stumble", mutedRef.current);
              }
            }
          }
          if (obs.z > -15 && !obs.hit) {
            remaining.push(obs);
          }
        }
        w.obstacles = remaining;

        if (w.gap <= 0) {
          finishMatch("chaser", "Caught right on the tracks!");
          return;
        }
        if (w.distance >= GOAL_METERS) {
          finishMatch("runner", `Escaped ${GOAL_METERS}m across the metro!`);
          return;
        }

        // Sync world snapshot to Chaser peer cleanly at ~12Hz
        if (isMultiplayer && socket && friendId && now - w.lastSyncSentAt > 80) {
          w.lastSyncSentAt = now;
          socket.emit("game:sync", {
            to: friendId,
            distance: w.distance,
            speed: w.speed,
            gap: w.gap,
            hearts: w.hearts,
            runnerLane: w.runnerLane,
            runnerJumpY: w.runnerJumpY,
            runnerSlideUntil: now < w.runnerSlideUntil,
            runnerStumbleUntil: now < w.runnerStumbleUntil,
            runnerBoostUntil: now < w.runnerBoostUntil,
            obstacles: w.obstacles.slice(0, 14),
          });
        }
      } else {
        // Chaser client smoothly extrapolates z locally between 80ms snapshots
        for (const obs of w.obstacles) {
          obs.z -= effectiveSpeed * dt;
        }
        w.obstacles = w.obstacles.filter((o) => o.z > -12);
      }

      // Update particles
      w.particles = w.particles
        .map((p) => ({
          ...p,
          x: p.x + p.vx * dt,
          y: p.y + p.vy * dt,
          life: p.life - dt,
        }))
        .filter((p) => p.life > 0);

      // ===== RENDER 3D-PERSPECTIVE SUBWAY WORLD =====
      const cw = canvas.width;
      const ch = canvas.height;
      const horizonY = ch * 0.28;
      const groundBottomY = ch * 0.94;
      const vanishX = cw / 2;

      const project = (laneOffset, z) => {
        // z: 0 (camera) .. 150 (horizon)
        const depth = Math.max(0.06, Math.min(1, 1 - z / 155));
        const persp = Math.pow(depth, 1.55);
        const y = horizonY + (groundBottomY - horizonY) * persp;
        const trackHalfW = cw * (0.07 + 0.39 * persp);
        const laneSpacing = trackHalfW * 0.64;
        const x = vanishX + (laneOffset - 1) * laneSpacing;
        return { x, y, scale: 0.26 + 0.92 * persp, trackHalfW, laneSpacing };
      };

      // Sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, horizonY + 20);
      sky.addColorStop(0, "#090d1f");
      sky.addColorStop(0.65, "#1e1b4b");
      sky.addColorStop(1, "#4c0519");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, cw, horizonY + 10);

      // City skyline silhouettes
      ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
      const buildings = [24, 52, 34, 66, 40, 58, 30, 62, 38, 48];
      const bw = cw / buildings.length;
      buildings.forEach((bh, idx) => {
        ctx.fillRect(idx * bw + 2, horizonY - bh, bw - 4, bh + 4);
      });

      // Ground track bed
      const groundGrad = ctx.createLinearGradient(0, horizonY, 0, ch);
      groundGrad.addColorStop(0, "#1e293b");
      groundGrad.addColorStop(1, "#0f172a");
      ctx.fillStyle = groundGrad;
      ctx.fillRect(0, horizonY, cw, ch - horizonY);

      // Glowing metro asphalt trapezoid
      const topLeft = vanishX - cw * 0.07;
      const topRight = vanishX + cw * 0.07;
      const botLeft = vanishX - cw * 0.46;
      const botRight = vanishX + cw * 0.46;

      ctx.fillStyle = "#1e293b";
      ctx.beginPath();
      ctx.moveTo(topLeft, horizonY);
      ctx.lineTo(topRight, horizonY);
      ctx.lineTo(botRight, ch);
      ctx.lineTo(botLeft, ch);
      ctx.closePath();
      ctx.fill();

      // Glowing neon track borders
      ctx.strokeStyle = "#f43f5e";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(topLeft, horizonY);
      ctx.lineTo(botLeft, ch);
      ctx.moveTo(topRight, horizonY);
      ctx.lineTo(botRight, ch);
      ctx.stroke();

      // Lane dividers + rails
      ctx.strokeStyle = "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 2;
      [-0.5, 0.5].forEach((offset) => {
        const pTop = project(1 + offset, 150);
        const pBot = project(1 + offset, 0);
        ctx.beginPath();
        ctx.moveTo(pTop.x, pTop.y);
        ctx.lineTo(pBot.x, pBot.y);
        ctx.stroke();
      });

      // Moving railway sleepers (gives strong Subway speed illusion!)
      const tieOffset = (w.distance * 1.4) % 12;
      for (let z = 148 - tieOffset; z > 4; z -= 12) {
        const p = project(1, z);
        ctx.strokeStyle = `rgba(226, 232, 240, ${Math.min(0.32, p.scale * 0.3)})`;
        ctx.lineWidth = Math.max(1, p.scale * 3.5);
        ctx.beginPath();
        ctx.moveTo(p.x - p.trackHalfW * 0.92, p.y);
        ctx.lineTo(p.x + p.trackHalfW * 0.92, p.y);
        ctx.stroke();
      }

      // Painter's algorithm sort: draw far objects first, then Chaser & Runner
      const drawables = w.obstacles.map((o) => ({ kind: "obs", z: o.z, obs: o }));

      // Runner sits at z = 14; Chaser sits dynamically closer behind Runner based on gap!
      const chaserZ = Math.max(15.2, 14 + (w.gap / INITIAL_GAP) * 10);
      drawables.push({ kind: "runner", z: 14 });
      drawables.push({ kind: "chaser", z: chaserZ });
      drawables.sort((a, b) => b.z - a.z);

      const chaserGender = runnerGender === "boy" ? "girl" : "boy";
      const runnerLabel =
        myRole === "runner" ? myName : isMultiplayer ? friendName : "Runner";
      const chaserLabel =
        myRole === "chaser" ? myName : isMultiplayer ? friendName : "Chaser";

      for (const item of drawables) {
        if (item.kind === "obs") {
          const obs = item.obs;
          if (obs.z < 2 || obs.z > 152) continue;
          const p = project(obs.lane, obs.z);
          const s = p.scale;

          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.scale(s, s);

          if (obs.kind === "train") {
            // 3D Subway Metro Car
            ctx.fillStyle = "#dc2626";
            ctx.beginPath();
            ctx.roundRect(-42, -108, 84, 108, 12);
            ctx.fill();
            ctx.fillStyle = "#991b1b";
            ctx.fillRect(-42, -26, 84, 26);
            // Windshield
            ctx.fillStyle = "#bae6fd";
            ctx.beginPath();
            ctx.roundRect(-30, -92, 60, 34, 8);
            ctx.fill();
            // Headlights
            ctx.fillStyle = "#fef08a";
            ctx.beginPath();
            ctx.arc(-24, -40, 7, 0, Math.PI * 2);
            ctx.arc(24, -40, 7, 0, Math.PI * 2);
            ctx.fill();
          } else if (obs.kind === "hurdle" || obs.kind === "trap") {
            ctx.fillStyle = obs.kind === "trap" ? "#e11d48" : "#f59e0b";
            ctx.beginPath();
            ctx.roundRect(-38, -34, 76, 22, 6);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.fillRect(-26, -34, 12, 22);
            ctx.fillRect(14, -34, 12, 22);
            ctx.fillStyle = "#475569";
            ctx.fillRect(-30, -12, 8, 14);
            ctx.fillRect(22, -12, 8, 14);
          } else if (obs.kind === "highbar") {
            // Overhead sign -> slide under
            ctx.fillStyle = "#64748b";
            ctx.fillRect(-40, -104, 8, 104);
            ctx.fillRect(32, -104, 8, 104);
            ctx.fillStyle = "#0ea5e9";
            ctx.beginPath();
            ctx.roundRect(-42, -110, 84, 44, 8);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 16px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("SLIDE ↓", 0, -83);
          } else if (obs.kind === "heart") {
            const bob = Math.sin(now * 0.008 + obs.id) * 6;
            ctx.fillStyle = "#f43f5e";
            ctx.beginPath();
            ctx.arc(-8, -32 + bob, 10, 0, Math.PI * 2);
            ctx.arc(8, -32 + bob, 10, 0, Math.PI * 2);
            ctx.lineTo(0, -14 + bob);
            ctx.closePath();
            ctx.fill();
            ctx.fillStyle = "rgba(255,255,255,0.6)";
            ctx.beginPath();
            ctx.arc(-10, -35 + bob, 3, 0, Math.PI * 2);
            ctx.fill();
          } else if (obs.kind === "boost") {
            const bob = Math.sin(now * 0.01 + obs.id) * 7;
            ctx.fillStyle = "#facc15";
            ctx.beginPath();
            ctx.arc(0, -34 + bob, 18, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#0f172a";
            ctx.font = "bold 18px system-ui, sans-serif";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText("⚡", 0, -34 + bob);
          }

          ctx.restore();
        } else if (item.kind === "runner") {
          const p = project(w.runnerVisualLane, 14);
          drawSubwayCharacter(ctx, {
            x: p.x,
            groundY: p.y,
            scale: p.scale * 0.98,
            gender: runnerGender,
            faceImage: runnerGender === "boy" ? boyImgRef.current : girlImgRef.current,
            label: runnerLabel,
            phase: w.phase,
            jumpHeight: w.runnerJumpY * 0.34,
            isSliding: now < w.runnerSlideUntil,
            isStumbled: now < w.runnerStumbleUntil,
            isChaser: false,
            hasBoost: now < w.runnerBoostUntil,
          });
        } else if (item.kind === "chaser") {
          // Chaser runs visibly behind Runner — draws closer as gap shrinks!
          const p = project(w.chaserVisualLane, chaserZ);
          drawSubwayCharacter(ctx, {
            x: p.x + 6,
            groundY: p.y + 18,
            scale: p.scale * 1.12,
            gender: chaserGender,
            faceImage: chaserGender === "boy" ? boyImgRef.current : girlImgRef.current,
            label: chaserLabel,
            phase: w.phase + 1.4,
            jumpHeight: w.chaserJumpY * 0.32,
            isSliding: false,
            isStumbled: false,
            isChaser: true,
            hasBoost: now < w.chaserBoostUntil,
          });
        }
      }

      // Floating particles on heart collect
      const runnerAnchor = project(w.runnerVisualLane, 14);
      for (const pt of w.particles) {
        ctx.fillStyle = pt.color;
        ctx.globalAlpha = Math.max(0, pt.life * 2);
        ctx.beginPath();
        ctx.arc(runnerAnchor.x + pt.x, runnerAnchor.y + pt.y, 4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;

      if (now - lastHudUpdate > 90) {
        lastHudUpdate = now;
        setHud({
          distance: Math.round(w.distance),
          gap: Math.max(0, Math.round(w.gap)),
          hearts: w.hearts,
          boostActive: now < w.runnerBoostUntil,
          dashCooldown: Math.max(0, Math.ceil((w.dashReadyAt - now) / 1000)),
          trapCooldown: Math.max(0, Math.ceil((w.trapReadyAt - now) / 1000)),
        });
      }

      animFrameRef.current = requestAnimationFrame(tick);
    };

    animFrameRef.current = requestAnimationFrame(tick);
    return () => {
      if (animFrameRef.current) cancelAnimationFrame(animFrameRef.current);
    };
  }, [
    finishMatch,
    friendId,
    isMultiplayer,
    myName,
    friendName,
    myRole,
    runnerGender,
    socket,
    stage,
  ]);

  if (!gameRequest) return null;

  const handleClose = () => {
    worldRef.current.running = false;
    if (isMultiplayer && socket && friendId) {
      socket.emit("game:leave", { to: friendId });
    }
    dispatch(setGameRequest(null));
  };

  const handleStartSolo = () => {
    setIsMultiplayer(false);
    resetWorld();
    setStage("playing");
  };

  const handleInviteFriend = () => {
    if (!socket || !friendId) return;
    gameIdRef.current = `g-${Date.now()}`;
    socket.emit("game:invite", {
      to: friendId,
      gameId: gameIdRef.current,
      runnerGender,
      inviterRole: myRole,
      boyPhoto,
      girlPhoto,
    });
    setStage("waiting");
    setStatusBanner(`Waiting for ${friendName} to join...`);
  };

  const handleAcceptInvite = () => {
    if (!socket || !friendId) return;
    socket.emit("game:accept", {
      to: friendId,
      gameId: gameIdRef.current,
      runnerGender,
      boyPhoto,
      girlPhoto,
    });
    setIsMultiplayer(true);
    resetWorld();
    setStage("playing");
  };

  const handleDeclineInvite = () => {
    if (socket && friendId) {
      socket.emit("game:decline", { to: friendId, gameId: gameIdRef.current });
    }
    dispatch(setGameRequest(null));
  };

  const handleRematch = (swapRoles = false) => {
    const nextGender = runnerGender;
    if (swapRoles) {
      setMyRole((prev) => (prev === "runner" ? "chaser" : "runner"));
    }
    if (isMultiplayer && socket && friendId) {
      socket.emit("game:action", {
        to: friendId,
        type: "rematch",
        runnerGender: nextGender,
        swapRoles,
      });
    }
    resetWorld();
    setStage("playing");
  };

  const chaserGender = runnerGender === "boy" ? "girl" : "boy";

  return (
    <div className="fixed inset-0 z-[95] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-2 sm:p-4">
      <div className="w-full max-w-2xl h-[92dvh] max-h-[820px] bg-slate-900 text-white rounded-3xl border border-rose-500/30 shadow-[0_24px_70px_rgba(244,63,94,0.28)] flex flex-col overflow-hidden">
        {/* Top Bar */}
        <div className="px-4 py-3 bg-slate-950/80 border-b border-white/10 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-br from-rose-500 to-pink-600 flex items-center justify-center shrink-0">
              <FaGamepad className="text-base" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-bold truncate">
                Metro Chase: Ladka vs Ladki
              </h2>
              <p className="text-[11px] text-rose-300 truncate">
                {runnerGender === "boy"
                  ? "Ladka bhaagega 🏃‍♂️ • Ladki pakdegi 🏃‍♀️"
                  : "Ladki bhaagegi 🏃‍♀️ • Ladka pakdega 🏃‍♂️"}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              title={muted ? "Unmute SFX" : "Mute SFX"}
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center cursor-pointer transition"
            >
              {muted ? <FaVolumeMute /> : <FaVolumeUp />}
            </button>
            <button
              type="button"
              onClick={handleClose}
              aria-label="Close game"
              className="w-9 h-9 rounded-full bg-rose-500/20 hover:bg-rose-500 text-rose-300 hover:text-white flex items-center justify-center cursor-pointer transition"
            >
              <FaTimes />
            </button>
          </div>
        </div>

        {/* LOBBY STAGE */}
        {(stage === "lobby" || stage === "waiting") && (
          <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
            {statusBanner && (
              <div className="px-4 py-2.5 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-xs sm:text-sm text-rose-200 text-center font-medium">
                {statusBanner}
              </div>
            )}

            {/* Character Photo Cards */}
            <div className="grid grid-cols-2 gap-3 sm:gap-4">
              {/* Ladka Card */}
              <div className="rounded-2xl bg-slate-800/80 border border-cyan-400/30 p-3 flex flex-col items-center text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-cyan-300">
                  Boy Character (Ladka)
                </span>
                <div className="mt-2 relative w-20 h-20 rounded-full bg-slate-900 border-2 border-cyan-400 overflow-hidden flex items-center justify-center">
                  {boyPhoto ? (
                    <img
                      src={boyPhoto}
                      alt="Boy avatar"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl">🧑</span>
                  )}
                  {processingSlot === "boy" && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-[10px]">
                      AI...
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-xs font-semibold text-white">
                  {runnerGender === "boy" ? "Runner 🏃‍♂️" : "Chaser ⚡"}
                </p>
                <label className="mt-2 px-3 py-1.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition">
                  <FaCamera />
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) =>
                      handleUploadCharacterPhoto("boy", e.target.files?.[0])
                    }
                  />
                </label>
              </div>

              {/* Ladki Card */}
              <div className="rounded-2xl bg-slate-800/80 border border-rose-400/30 p-3 flex flex-col items-center text-center">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-300">
                  Girl Character (Ladki)
                </span>
                <div className="mt-2 relative w-20 h-20 rounded-full bg-slate-900 border-2 border-rose-400 overflow-hidden flex items-center justify-center">
                  {girlPhoto ? (
                    <img
                      src={girlPhoto}
                      alt="Girl avatar"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-3xl">👩</span>
                  )}
                  {processingSlot === "girl" && (
                    <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-[10px]">
                      AI...
                    </div>
                  )}
                </div>
                <p className="mt-1.5 text-xs font-semibold text-white">
                  {runnerGender === "girl" ? "Runner 🏃‍♀️" : "Chaser 💕"}
                </p>
                <label className="mt-2 px-3 py-1.5 rounded-xl bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer transition">
                  <FaCamera />
                  Upload Photo
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={(e) =>
                      handleUploadCharacterPhoto("girl", e.target.files?.[0])
                    }
                  />
                </label>
              </div>
            </div>

            {/* Who Runs & Who Chases */}
            {!incomingInvite && (
              <div className="rounded-2xl bg-slate-800/60 border border-white/10 p-3.5 space-y-3">
                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Chase Mode Chunein
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setRunnerGender("boy")}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        runnerGender === "boy"
                          ? "bg-rose-500 border-rose-400 text-white"
                          : "bg-slate-900/60 border-white/10 text-slate-300"
                      }`}
                    >
                      Ladka Run • Ladki Pakde
                    </button>
                    <button
                      type="button"
                      onClick={() => setRunnerGender("girl")}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        runnerGender === "girl"
                          ? "bg-rose-500 border-rose-400 text-white"
                          : "bg-slate-900/60 border-white/10 text-slate-300"
                      }`}
                    >
                      Ladki Run • Ladka Pakde
                    </button>
                  </div>
                </div>

                <div>
                  <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                    Aap Kya Banoge?
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMyRole("runner")}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        myRole === "runner"
                          ? "bg-cyan-600 border-cyan-400 text-white"
                          : "bg-slate-900/60 border-white/10 text-slate-300"
                      }`}
                    >
                      Main Bhaagunga (Runner)
                    </button>
                    <button
                      type="button"
                      onClick={() => setMyRole("chaser")}
                      className={`py-2 px-3 rounded-xl text-xs font-semibold border transition cursor-pointer ${
                        myRole === "chaser"
                          ? "bg-rose-600 border-rose-400 text-white"
                          : "bg-slate-900/60 border-white/10 text-slate-300"
                      }`}
                    >
                      Main Pakdunga (Chaser)
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Action Buttons */}
            {incomingInvite ? (
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={handleDeclineInvite}
                  className="flex-1 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 font-semibold text-sm cursor-pointer transition"
                >
                  Decline
                </button>
                <button
                  type="button"
                  onClick={handleAcceptInvite}
                  className="flex-[2] py-3 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-500 hover:opacity-95 font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                >
                  <FaPlay className="text-xs" />
                  Accept & Play Live!
                </button>
              </div>
            ) : stage === "waiting" ? (
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (socket && friendId) {
                      socket.emit("game:leave", { to: friendId });
                    }
                    setStage("lobby");
                    setStatusBanner("");
                  }}
                  className="flex-1 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 font-semibold text-sm cursor-pointer transition"
                >
                  Cancel Invite
                </button>
                <button
                  type="button"
                  onClick={handleStartSolo}
                  className="flex-1 py-3 rounded-2xl bg-rose-500 hover:bg-rose-600 font-semibold text-sm cursor-pointer transition"
                >
                  Play Solo Instead
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {friendId && (
                  <button
                    type="button"
                    onClick={handleInviteFriend}
                    className="py-3.5 px-4 rounded-2xl bg-gradient-to-r from-rose-500 to-pink-600 hover:opacity-95 font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                  >
                    <FaUserFriends />
                    Invite {friendName} (2P Live)
                  </button>
                )}
                <button
                  type="button"
                  onClick={handleStartSolo}
                  className="py-3.5 px-4 rounded-2xl bg-cyan-600 hover:bg-cyan-500 font-bold text-sm flex items-center justify-center gap-2 shadow-lg cursor-pointer transition"
                >
                  <FaPlay className="text-xs" />
                  Play Solo (vs AI)
                </button>
              </div>
            )}

            <p className="text-[11px] text-slate-400 text-center">
              AI automatically crops your uploaded selfie onto your character! Swipe or use Arrow / WASD keys to play.
            </p>
          </div>
        )}

        {/* PLAYING STAGE */}
        {stage === "playing" && (
          <div className="flex-1 flex flex-col min-h-0 relative">
            {/* Live HUD */}
            <div className="px-4 py-2 bg-slate-950/90 border-b border-white/10 flex items-center justify-between text-xs">
              <div className="flex items-center gap-3">
                <span className="font-bold text-cyan-300">
                  {hud.distance}m / {GOAL_METERS}m
                </span>
                <span className="flex items-center gap-1 text-rose-400 font-bold">
                  <FaHeart /> {hud.hearts}
                </span>
                {hud.boostActive && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold text-[10px]">
                    TURBO ⚡
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-slate-400">Chaser Gap:</span>
                <span
                  className={`font-bold px-2 py-0.5 rounded-full ${
                    hud.gap <= 8
                      ? "bg-red-500/30 text-red-300 animate-pulse"
                      : "bg-rose-500/20 text-rose-300"
                  }`}
                >
                  {hud.gap}m
                </span>
              </div>
            </div>

            {/* Canvas Container (supports touch swipe!) */}
            <div
              className="flex-1 min-h-0 relative flex items-center justify-center bg-slate-950 overflow-hidden"
              onTouchStart={(e) => {
                const t = e.touches?.[0];
                if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const start = touchStartRef.current;
                const t = e.changedTouches?.[0];
                if (!start || !t) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) < 22 && Math.abs(dy) < 22) return;
                if (Math.abs(dx) > Math.abs(dy)) {
                  triggerMove(dx < 0 ? "left" : "right");
                } else {
                  triggerMove(dy < 0 ? "jump" : "slide");
                }
                touchStartRef.current = null;
              }}
            >
              <canvas
                ref={canvasRef}
                width={420}
                height={520}
                className="w-full h-full object-contain select-none"
              />
            </div>

            {/* Mobile + Desktop On-Screen Controls */}
            <div className="px-3 py-2.5 bg-slate-950 border-t border-white/10 flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => triggerMove("left")}
                  className="w-12 h-11 rounded-xl bg-white/10 active:bg-rose-500 flex items-center justify-center cursor-pointer"
                >
                  <FaArrowLeft />
                </button>
                <button
                  type="button"
                  onClick={() => triggerMove("right")}
                  className="w-12 h-11 rounded-xl bg-white/10 active:bg-rose-500 flex items-center justify-center cursor-pointer"
                >
                  <FaArrowRight />
                </button>
              </div>

              <span className="hidden sm:inline text-[11px] text-slate-400">
                You: <strong className="text-white">{myRole === "runner" ? "Runner" : "Chaser"}</strong> ({myRole === "runner" ? runnerGender : chaserGender})
              </span>

              {myRole === "runner" ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => triggerMove("slide")}
                    className="px-3.5 h-11 rounded-xl bg-sky-500/25 active:bg-sky-500 text-sky-200 font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <FaArrowDown /> Slide
                  </button>
                  <button
                    type="button"
                    onClick={() => triggerMove("jump")}
                    className="px-3.5 h-11 rounded-xl bg-rose-500 active:bg-rose-600 text-white font-bold text-xs flex items-center gap-1 cursor-pointer"
                  >
                    <FaArrowUp /> Jump
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={hud.trapCooldown > 0}
                    onClick={() => triggerMove("trap")}
                    className="px-3 h-11 rounded-xl bg-amber-500/25 active:bg-amber-500 text-amber-200 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    🚧 {hud.trapCooldown > 0 ? `${hud.trapCooldown}s` : "Trap"}
                  </button>
                  <button
                    type="button"
                    disabled={hud.dashCooldown > 0}
                    onClick={() => triggerMove("dash")}
                    className="px-3.5 h-11 rounded-xl bg-rose-500 active:bg-rose-600 text-white font-bold text-xs flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <FaBolt /> {hud.dashCooldown > 0 ? `${hud.dashCooldown}s` : "Catch Dash"}
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        {/* GAME OVER STAGE */}
        {stage === "gameover" && resultInfo && (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center space-y-4">
            <div className="w-20 h-20 rounded-full bg-gradient-to-br from-rose-500 to-amber-500 flex items-center justify-center text-3xl shadow-lg shadow-rose-500/30">
              {resultInfo.winnerRole === "chaser" ? "💕" : <FaTrophy />}
            </div>

            <div>
              <h3 className="text-2xl font-extrabold text-white">
                {resultInfo.winnerRole === "chaser"
                  ? `${
                      (runnerGender === "boy" ? "Ladki" : "Ladka")
                    } Ne Pakad Liya! 💕`
                  : `${
                      (runnerGender === "boy" ? "Ladka" : "Ladki")
                    } Jeet Gaya! 🏆`}
              </h3>
              <p className="text-sm text-slate-300 mt-1">{resultInfo.reason}</p>
            </div>

            <div className="flex items-center gap-4 bg-slate-800/80 border border-white/10 rounded-2xl px-6 py-3">
              <div>
                <p className="text-[11px] text-slate-400">Distance</p>
                <p className="text-lg font-bold text-cyan-300">
                  {resultInfo.distance}m
                </p>
              </div>
              <div className="w-px h-8 bg-white/10" />
              <div>
                <p className="text-[11px] text-slate-400">Hearts</p>
                <p className="text-lg font-bold text-rose-400">
                  {resultInfo.hearts} 💕
                </p>
              </div>
            </div>

            <div className="flex flex-wrap justify-center gap-3 w-full max-w-sm">
              <button
                type="button"
                onClick={() => handleRematch(false)}
                className="flex-1 py-3 px-4 rounded-2xl bg-rose-500 hover:bg-rose-600 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <FaRedo className="text-xs" /> Play Again
              </button>
              <button
                type="button"
                onClick={() => handleRematch(true)}
                className="flex-1 py-3 px-4 rounded-2xl bg-cyan-600 hover:bg-cyan-500 font-bold text-sm flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <FaExchangeAlt className="text-xs" /> Swap Roles
              </button>
            </div>

            <button
              type="button"
              onClick={() => setStage("lobby")}
              className="text-xs text-slate-400 hover:text-white underline cursor-pointer"
            >
              Change Character Photos / Back to Lobby
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

export default ChaseGameModal;
