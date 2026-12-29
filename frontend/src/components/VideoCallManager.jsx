import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import axios from "axios";
import {
  FaDesktop,
  FaHeart,
  FaMagic,
  FaMicrophone,
  FaMicrophoneSlash,
  FaMobileAlt,
  FaPhone,
  FaPhoneSlash,
  FaSyncAlt,
  FaVideo,
  FaVideoSlash,
  FaVolumeUp,
} from "react-icons/fa";
import dp from "../assets/dp.png";
import { serverUrl } from "../main";
import { setCallRequest } from "../store/reducer/UserSlice";
import {
  VIDEO_FILTERS,
  createVideoEffectsPipeline,
} from "../utils/videoEffects";
import {
  GIRL_VOICE_OPTIONS,
  createCallVoicePipeline,
} from "../utils/girlVoiceProcessor";

const ICE_CONFIG = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

function formatDuration(totalSeconds) {
  const mins = Math.floor(totalSeconds / 60)
    .toString()
    .padStart(2, "0");
  const secs = (totalSeconds % 60).toString().padStart(2, "0");
  return `${mins}:${secs}`;
}

const GESTURE_LABELS = {
  heart: "🫶 Heart detected!",
  sparkle: "✌️ Sparkles!",
  thumbsup: "👍 Like!",
};

const VideoCallManager = () => {
  const { socket, callRequest, userData } = useSelector((state) => state.user);
  const dispatch = useDispatch();

  // idle | calling | ringing | incoming | connecting | connected
  const [callState, setCallState] = useState("idle");
  const [callType, setCallType] = useState("video");
  const [peerUser, setPeerUser] = useState(null);
  const [isMuted, setIsMuted] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [facingMode, setFacingMode] = useState("user"); // "user" (front) | "environment" (rear)
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [switchingCamera, setSwitchingCamera] = useState(false);
  const [duration, setDuration] = useState(0);
  const [statusNotice, setStatusNotice] = useState("");

  // Stylish Filters & Hand Gesture FX state
  const [activeFilter, setActiveFilter] = useState("normal");
  const [showFilters, setShowFilters] = useState(false);
  const [gesturesEnabled, setGesturesEnabled] = useState(true);
  const [gestureBadge, setGestureBadge] = useState("");
  const [isScreenSharing, setIsScreenSharing] = useState(false);

  // Girl Voice state (Live mic pitch + Gemini AI Speak in call)
  const [liveGirlVoice, setLiveGirlVoice] = useState(false);
  const [aiSpeakState, setAiSpeakState] = useState("idle"); // "idle" | "recording" | "converting" | "speaking"
  const [aiVoiceName, setAiVoiceName] = useState(
    () => localStorage.getItem("ps_girl_voice_name") || "Aoede"
  );

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  const pcRef = useRef(null);
  const rawLocalStreamRef = useRef(null);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const effectsPipelineRef = useRef(null);
  const voicePipelineRef = useRef(null);
  const aiRecorderRef = useRef(null);
  const aiChunksRef = useRef([]);
  const liveGirlVoiceRef = useRef(false);
  const aiVoiceNameRef = useRef(aiVoiceName);
  const incomingOfferRef = useRef(null);
  const pendingCandidatesRef = useRef([]);
  const peerIdRef = useRef(null);
  const callStateRef = useRef("idle");
  const activeFilterRef = useRef("normal");
  const gesturesEnabledRef = useRef(true);
  const noticeTimerRef = useRef(null);
  const gestureTimerRef = useRef(null);
  const ringTimeoutRef = useRef(null);

  useEffect(() => {
    callStateRef.current = callState;
  }, [callState]);

  useEffect(() => {
    activeFilterRef.current = activeFilter;
    effectsPipelineRef.current?.setFilter(activeFilter);
  }, [activeFilter]);

  useEffect(() => {
    gesturesEnabledRef.current = gesturesEnabled;
    effectsPipelineRef.current?.setGesturesEnabled(gesturesEnabled);
  }, [gesturesEnabled]);

  useEffect(() => {
    liveGirlVoiceRef.current = liveGirlVoice;
    voicePipelineRef.current?.setLiveGirlMode(liveGirlVoice);
  }, [liveGirlVoice]);

  useEffect(() => {
    aiVoiceNameRef.current = aiVoiceName;
  }, [aiVoiceName]);

  const showNotice = useCallback((text) => {
    setStatusNotice(text);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => {
      setStatusNotice("");
    }, 3000);
  }, []);

  const showGestureBadge = useCallback((gesture) => {
    setGestureBadge(GESTURE_LABELS[gesture] || "✨ Effect!");
    if (gestureTimerRef.current) clearTimeout(gestureTimerRef.current);
    gestureTimerRef.current = setTimeout(() => {
      setGestureBadge("");
    }, 1400);
  }, []);

  const cleanupCall = useCallback(() => {
    if (ringTimeoutRef.current) {
      clearTimeout(ringTimeoutRef.current);
      ringTimeoutRef.current = null;
    }

    if (effectsPipelineRef.current) {
      effectsPipelineRef.current.destroy();
      effectsPipelineRef.current = null;
    }

    if (aiRecorderRef.current && aiRecorderRef.current.state !== "inactive") {
      try {
        aiRecorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    aiRecorderRef.current = null;
    aiChunksRef.current = [];

    if (voicePipelineRef.current) {
      voicePipelineRef.current.destroy();
      voicePipelineRef.current = null;
    }

    if (pcRef.current) {
      pcRef.current.onicecandidate = null;
      pcRef.current.ontrack = null;
      pcRef.current.onconnectionstatechange = null;
      pcRef.current.close();
      pcRef.current = null;
    }

    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((track) => track.stop());
      screenStreamRef.current = null;
    }

    if (rawLocalStreamRef.current) {
      rawLocalStreamRef.current.getTracks().forEach((track) => track.stop());
      rawLocalStreamRef.current = null;
    }

    localStreamRef.current = null;
    remoteStreamRef.current = null;

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (remoteVideoRef.current) remoteVideoRef.current.srcObject = null;
    if (remoteAudioRef.current) remoteAudioRef.current.srcObject = null;

    incomingOfferRef.current = null;
    pendingCandidatesRef.current = [];
    peerIdRef.current = null;

    setCallState("idle");
    setPeerUser(null);
    setIsMuted(false);
    setIsCameraOff(false);
    setFacingMode("user");
    setIsSpeakerOn(true);
    setSwitchingCamera(false);
    setIsScreenSharing(false);
    setDuration(0);
    setShowFilters(false);
    setGestureBadge("");
    setLiveGirlVoice(false);
    setAiSpeakState("idle");

    try {
      window.PrivateSpaceAudio?.resetAudioMode?.();
    } catch {
      // ignore on web
    }
  }, []);

  const attachStreams = useCallback(() => {
    if (localVideoRef.current) {
      const localSrc = screenStreamRef.current || localStreamRef.current;
      if (localSrc) localVideoRef.current.srcObject = localSrc;
    }
    if (remoteVideoRef.current && remoteStreamRef.current) {
      remoteVideoRef.current.srcObject = remoteStreamRef.current;
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      remoteAudioRef.current.srcObject = remoteStreamRef.current;
    }
  }, []);

  useEffect(() => {
    attachStreams();
  }, [callState, callType, attachStreams]);

  // Auto-end unanswered calls after 35s (logs as missed call)
  useEffect(() => {
    if (callState !== "calling" && callState !== "ringing") {
      if (ringTimeoutRef.current) {
        clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
      return;
    }

    ringTimeoutRef.current = setTimeout(() => {
      if (socket && peerIdRef.current) {
        socket.emit("call:end", { to: peerIdRef.current });
      }
      cleanupCall();
      showNotice("No answer");
    }, 35000);

    return () => {
      if (ringTimeoutRef.current) {
        clearTimeout(ringTimeoutRef.current);
        ringTimeoutRef.current = null;
      }
    };
  }, [callState, socket, cleanupCall, showNotice]);

  useEffect(() => {
    if (callState !== "connected") return;
    const timer = setInterval(() => {
      setDuration((prev) => prev + 1);
    }, 1000);
    return () => clearInterval(timer);
  }, [callState]);

  const flushPendingCandidates = useCallback(async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;

    while (pendingCandidatesRef.current.length > 0) {
      const candidate = pendingCandidatesRef.current.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.log("ICE flush error:", err);
      }
    }
  }, []);

  const createPeerConnection = useCallback(
    (targetUserId) => {
      const pc = new RTCPeerConnection(ICE_CONFIG);

      pc.onicecandidate = (event) => {
        if (event.candidate && socket && targetUserId) {
          socket.emit("call:ice-candidate", {
            to: targetUserId,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const [stream] = event.streams;
        if (stream) {
          remoteStreamRef.current = stream;
          attachStreams();
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === "connected") {
          setCallState("connected");
        } else if (
          pc.connectionState === "failed" ||
          pc.connectionState === "closed"
        ) {
          cleanupCall();
          showNotice("Call disconnected");
        }
      };

      pcRef.current = pc;
      return pc;
    },
    [socket, attachStreams, cleanupCall, showNotice]
  );

  const applyAudioOutput = useCallback(async (speakerOn) => {
    setIsSpeakerOn(speakerOn);

    // Android Capacitor APK native AudioManager routing
    try {
      window.PrivateSpaceAudio?.setSpeakerOn?.(speakerOn);
    } catch {
      // ignore
    }

    // Browser Web Audio output sink routing (when multiple outputs are exposed)
    try {
      if (navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === "audiooutput");
        if (outputs.length > 1) {
          const target = speakerOn
            ? outputs.find((d) => /speaker/i.test(d.label)) || outputs[0]
            : outputs.find((d) => /earpiece|phone|receiver|head/i.test(d.label)) ||
              outputs[outputs.length - 1];

          if (target?.deviceId) {
            if (typeof remoteAudioRef.current?.setSinkId === "function") {
              await remoteAudioRef.current.setSinkId(target.deviceId);
            }
            if (typeof remoteVideoRef.current?.setSinkId === "function") {
              await remoteVideoRef.current.setSinkId(target.deviceId);
            }
          }
        }
      }
    } catch {
      // Browser may restrict setSinkId without explicit permissions
    }
  }, []);

  const prepareLocalStream = useCallback(
    async (type) => {
      const defaultSpeaker = type === "video";
      applyAudioOutput(defaultSpeaker);

      const rawStream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: type === "video" ? { facingMode: "user" } : false,
      });
      rawLocalStreamRef.current = rawStream;
      setFacingMode("user");

      const voicePipeline = createCallVoicePipeline(rawStream);
      voicePipeline.setLiveGirlMode(liveGirlVoiceRef.current);
      voicePipelineRef.current = voicePipeline;
      const outAudioTrack =
        voicePipeline.outputTrack || rawStream.getAudioTracks()[0] || null;

      if (type === "video") {
        const pipeline = createVideoEffectsPipeline({
          sourceStream: rawStream,
          initialFilterId: activeFilterRef.current,
          onGestureDetected: (gesture) => showGestureBadge(gesture),
        });
        pipeline.setGesturesEnabled(gesturesEnabledRef.current);
        effectsPipelineRef.current = pipeline;

        const videoTracks = pipeline.stream.getVideoTracks();
        const combined = new MediaStream([
          ...videoTracks,
          ...(outAudioTrack ? [outAudioTrack] : []),
        ]);
        localStreamRef.current = combined;
        return combined;
      }

      const audioOnlyStream = new MediaStream(
        outAudioTrack ? [outAudioTrack] : []
      );
      localStreamRef.current = audioOnlyStream;
      return audioOnlyStream;
    },
    [showGestureBadge, applyAudioOutput]
  );

  // Handle outgoing call triggered from MessageArea header
  useEffect(() => {
    if (!callRequest || !socket || !userData) return;

    const startOutgoingCall = async () => {
      const { user, callType: requestedType } = callRequest;
      dispatch(setCallRequest(null));

      if (callStateRef.current !== "idle") {
        showNotice("You are already in a call");
        return;
      }

      if (!user?._id) return;

      const type = requestedType === "audio" ? "audio" : "video";
      setCallType(type);
      setPeerUser(user);
      peerIdRef.current = user._id;
      setCallState("calling");

      try {
        const stream = await prepareLocalStream(type);
        const pc = createPeerConnection(user._id);
        stream.getTracks().forEach((track) => pc.addTrack(track, stream));

        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        attachStreams();

        socket.emit("call:offer", {
          to: user._id,
          offer,
          callType: type,
        });
      } catch (err) {
        console.log("Outgoing call error:", err);
        cleanupCall();
        showNotice(
          err?.name === "NotAllowedError"
            ? "Camera / Microphone permission denied"
            : "Could not access camera or microphone"
        );
      }
    };

    startOutgoingCall();
  }, [
    callRequest,
    socket,
    userData,
    dispatch,
    prepareLocalStream,
    createPeerConnection,
    attachStreams,
    cleanupCall,
    showNotice,
  ]);

  // Listen for incoming WebRTC signaling events
  useEffect(() => {
    if (!socket) return;

    const handleIncoming = ({ from, fromUser, offer, callType: incomingType }) => {
      if (callStateRef.current !== "idle") {
        socket.emit("call:busy", { to: from });
        return;
      }

      peerIdRef.current = from;
      incomingOfferRef.current = offer;
      setPeerUser(fromUser || { _id: from, username: "Friend" });
      setCallType(incomingType === "audio" ? "audio" : "video");
      setCallState("incoming");
    };

    const handleAnswered = async ({ answer }) => {
      const pc = pcRef.current;
      if (!pc) return;
      try {
        setCallState("connecting");
        await pc.setRemoteDescription(new RTCSessionDescription(answer));
        await flushPendingCandidates();
      } catch (err) {
        console.log("Answer handling error:", err);
        cleanupCall();
        showNotice("Call connection failed");
      }
    };

    const handleIceCandidate = async ({ candidate }) => {
      if (!candidate) return;
      const pc = pcRef.current;
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.log("Add ICE error:", err);
        }
      } else {
        pendingCandidatesRef.current.push(candidate);
      }
    };

    const handleRejected = () => {
      cleanupCall();
      showNotice("Call declined");
    };

    const handleBusy = () => {
      cleanupCall();
      showNotice("User is busy on another call");
    };

    const handleUnavailable = ({ reason }) => {
      cleanupCall();
      showNotice(reason || "User unavailable");
    };

    const handleEnded = () => {
      cleanupCall();
      showNotice("Call ended");
    };

    const handleCallStatus = ({ status }) => {
      if (callStateRef.current !== "calling" && callStateRef.current !== "ringing") {
        return;
      }
      if (status === "ringing") {
        setCallState("ringing");
      } else if (status === "calling") {
        setCallState("calling");
      }
    };

    socket.on("call:status", handleCallStatus);
    socket.on("call:incoming", handleIncoming);
    socket.on("call:answered", handleAnswered);
    socket.on("call:ice-candidate", handleIceCandidate);
    socket.on("call:rejected", handleRejected);
    socket.on("call:busy", handleBusy);
    socket.on("call:unavailable", handleUnavailable);
    socket.on("call:ended", handleEnded);

    return () => {
      socket.off("call:status", handleCallStatus);
      socket.off("call:incoming", handleIncoming);
      socket.off("call:answered", handleAnswered);
      socket.off("call:ice-candidate", handleIceCandidate);
      socket.off("call:rejected", handleRejected);
      socket.off("call:busy", handleBusy);
      socket.off("call:unavailable", handleUnavailable);
      socket.off("call:ended", handleEnded);
    };
  }, [socket, flushPendingCandidates, cleanupCall, showNotice]);

  useEffect(() => {
    return () => {
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (gestureTimerRef.current) clearTimeout(gestureTimerRef.current);
      cleanupCall();
    };
  }, [cleanupCall]);

  const handleAcceptCall = async () => {
    if (!socket || !peerIdRef.current || !incomingOfferRef.current) return;

    const targetId = peerIdRef.current;
    const offer = incomingOfferRef.current;
    setCallState("connecting");

    try {
      const stream = await prepareLocalStream(callType);
      const pc = createPeerConnection(targetId);
      stream.getTracks().forEach((track) => pc.addTrack(track, stream));

      await pc.setRemoteDescription(new RTCSessionDescription(offer));
      await flushPendingCandidates();

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      attachStreams();

      socket.emit("call:answer", {
        to: targetId,
        answer,
      });
    } catch (err) {
      console.log("Accept call error:", err);
      socket.emit("call:reject", { to: targetId });
      cleanupCall();
      showNotice(
        err?.name === "NotAllowedError"
          ? "Camera / Microphone permission denied"
          : "Could not access camera or microphone"
      );
    }
  };

  const handleRejectCall = () => {
    if (socket && peerIdRef.current) {
      socket.emit("call:reject", { to: peerIdRef.current });
    }
    cleanupCall();
  };

  const handleEndCall = () => {
    if (socket && peerIdRef.current) {
      socket.emit("call:end", { to: peerIdRef.current });
    }
    cleanupCall();
  };

  const toggleMute = () => {
    const audioTrack = rawLocalStreamRef.current?.getAudioTracks()[0];
    if (!audioTrack) return;
    const nextMuted = audioTrack.enabled;
    voicePipelineRef.current?.setMuted(nextMuted);
    audioTrack.enabled = !nextMuted;
    setIsMuted(nextMuted);
  };

  const handleToggleGeminiSpeakInCall = async () => {
    if (aiSpeakState === "converting" || aiSpeakState === "speaking") return;

    if (aiSpeakState === "recording") {
      if (aiRecorderRef.current && aiRecorderRef.current.state !== "inactive") {
        aiRecorderRef.current.stop();
      }
      return;
    }

    const rawStream = rawLocalStreamRef.current;
    const rawAudioTrack = rawStream?.getAudioTracks()?.[0];
    if (!rawAudioTrack) {
      showNotice("Microphone unavailable");
      return;
    }

    try {
      const micStream = new MediaStream([rawAudioTrack]);
      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";
      const recorder = mimeType
        ? new MediaRecorder(micStream, { mimeType })
        : new MediaRecorder(micStream);

      aiChunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) aiChunksRef.current.push(e.data);
      };

      recorder.onstop = async () => {
        const type = recorder.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : "webm";
        const blob = new Blob(aiChunksRef.current, { type });
        aiChunksRef.current = [];
        aiRecorderRef.current = null;

        if (blob.size === 0 || callStateRef.current === "idle") {
          setAiSpeakState("idle");
          return;
        }

        setAiSpeakState("converting");
        try {
          const formData = new FormData();
          formData.append("audio", blob, `call-speak.${ext}`);
          formData.append("voiceName", aiVoiceNameRef.current || "Aoede");

          const res = await axios.post(`${serverUrl}/api/ai/girl-voice`, formData, {
            withCredentials: true,
          });

          if (res.data?.audioBase64 && voicePipelineRef.current) {
            setAiSpeakState("speaking");
            await voicePipelineRef.current.playWavBase64(res.data.audioBase64);
          }
        } catch (err) {
          showNotice(
            err?.response?.data?.message || "Gemini Girl Voice error"
          );
        } finally {
          setAiSpeakState("idle");
        }
      };

      aiRecorderRef.current = recorder;
      recorder.start();
      setAiSpeakState("recording");
    } catch {
      setAiSpeakState("idle");
      showNotice("Could not start AI voice capture");
    }
  };

  const toggleCamera = () => {
    const videoTrack = rawLocalStreamRef.current?.getVideoTracks()[0];
    if (!videoTrack) return;
    videoTrack.enabled = !videoTrack.enabled;
    setIsCameraOff(!videoTrack.enabled);
  };

  const switchCamera = async () => {
    if (switchingCamera || callType !== "video") return;
    const nextMode = facingMode === "user" ? "environment" : "user";
    setSwitchingCamera(true);

    try {
      if (isScreenSharing) {
        await stopScreenShare();
      }

      const oldVideoTracks = rawLocalStreamRef.current?.getVideoTracks() || [];
      oldVideoTracks.forEach((t) => t.stop());

      let newCamStream;
      try {
        newCamStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { exact: nextMode } },
          audio: false,
        });
      } catch {
        newCamStream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: nextMode } },
          audio: false,
        });
      }

      const newVideoTrack = newCamStream.getVideoTracks()[0];
      if (!newVideoTrack) return;
      newVideoTrack.enabled = !isCameraOff;

      const audioTracks = rawLocalStreamRef.current?.getAudioTracks() || [];
      const combined = new MediaStream([newVideoTrack, ...audioTracks]);
      rawLocalStreamRef.current = combined;

      if (effectsPipelineRef.current) {
        effectsPipelineRef.current.updateSourceStream(combined);
      } else {
        localStreamRef.current = combined;
        const videoSender = pcRef.current
          ?.getSenders?.()
          .find((s) => s.track?.kind === "video");
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        }
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = combined;
        }
      }

      setFacingMode(nextMode);
    } catch (err) {
      console.log("Switch camera error:", err);
      showNotice("Could not switch camera on this device");
    } finally {
      setSwitchingCamera(false);
    }
  };

  const toggleSpeaker = () => {
    applyAudioOutput(!isSpeakerOn);
  };

  const stopScreenShare = useCallback(async () => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }

    const cameraTrack =
      effectsPipelineRef.current?.stream?.getVideoTracks?.()[0] ||
      rawLocalStreamRef.current?.getVideoTracks?.()[0] ||
      null;

    const videoSender = pcRef.current
      ?.getSenders?.()
      .find((s) => s.track?.kind === "video");

    if (videoSender && cameraTrack) {
      try {
        await videoSender.replaceTrack(cameraTrack);
      } catch (err) {
        console.log("Restore camera track error:", err);
      }
    }

    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current;
    }

    setIsScreenSharing(false);
  }, []);

  const toggleScreenShare = async () => {
    if (isScreenSharing) {
      await stopScreenShare();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      showNotice("Screen sharing is not supported on this browser");
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });

      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const videoSender = pcRef.current
        ?.getSenders?.()
        .find((s) => s.track?.kind === "video");

      if (videoSender) {
        await videoSender.replaceTrack(screenTrack);
      }

      screenStreamRef.current = displayStream;

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = displayStream;
      }

      // Restore camera automatically if user clicks browser's native "Stop sharing" button
      screenTrack.onended = () => {
        stopScreenShare();
      };

      setIsScreenSharing(true);
    } catch (err) {
      if (err?.name !== "NotAllowedError" && err?.name !== "AbortError") {
        console.log("Screen share error:", err);
        showNotice("Could not start screen sharing");
      }
    }
  };

  const handleManualHeart = () => {
    effectsPipelineRef.current?.triggerBurst("heart");
    showGestureBadge("heart");
  };

  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Brief Status Toast */}
      {statusNotice && callState === "idle" && (
        <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[70] bg-white border border-rose-200 text-rose-600 shadow-[0_8px_28px_rgba(244,63,94,0.2)] px-5 py-2.5 rounded-full text-sm font-semibold">
          {statusNotice}
        </div>
      )}

      {/* Incoming Call Popup */}
      {callState === "incoming" && peerUser && (
        <div className="fixed inset-0 z-[60] bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-[32px] border border-rose-100 shadow-[0_24px_60px_rgba(244,63,94,0.28)] overflow-hidden text-center">
            <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-6 pt-8 pb-10 rounded-b-[45px]">
              <p className="text-rose-100 text-xs font-bold uppercase tracking-widest mb-4">
                Incoming {callType === "video" ? "Video" : "Audio"} Call
              </p>

              <div className="relative mx-auto w-24 h-24">
                <span className="absolute inset-0 rounded-full bg-white/30 animate-ping" />
                <img
                  src={peerUser.image || dp}
                  alt={peerUser.username}
                  className="relative w-24 h-24 rounded-full object-cover border-4 border-white shadow-lg"
                />
              </div>

              <h2 className="text-white text-xl font-bold mt-4 truncate">
                {peerUser.name || peerUser.username}
              </h2>
              <p className="text-rose-100 text-sm">@{peerUser.username}</p>
            </div>

            <div className="p-6 flex items-center justify-center gap-8">
              <button
                type="button"
                onClick={handleRejectCall}
                className="flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <span className="w-14 h-14 rounded-full bg-rose-500 group-hover:bg-rose-600 text-white flex items-center justify-center shadow-lg shadow-rose-200 transition active:scale-95">
                  <FaPhoneSlash className="text-xl" />
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  Decline
                </span>
              </button>

              <button
                type="button"
                onClick={handleAcceptCall}
                className="flex flex-col items-center gap-1.5 cursor-pointer group"
              >
                <span className="w-14 h-14 rounded-full bg-emerald-500 group-hover:bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-200 transition active:scale-95">
                  {callType === "video" ? (
                    <FaVideo className="text-xl" />
                  ) : (
                    <FaPhone className="text-xl" />
                  )}
                </span>
                <span className="text-xs font-semibold text-slate-500">
                  Accept
                </span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active / Calling Screen */}
      {(callState === "calling" ||
        callState === "ringing" ||
        callState === "connecting" ||
        callState === "connected") && (
        <div className="fixed inset-0 z-[60] bg-slate-950/95 flex flex-col">
          {/* Top Bar */}
          <div className="relative z-10 px-5 py-4 flex items-center justify-between text-white bg-gradient-to-b from-black/60 to-transparent">
            <div className="flex items-center gap-3 min-w-0">
              <img
                src={peerUser?.image || dp}
                alt={peerUser?.username || "caller"}
                className="w-10 h-10 rounded-full object-cover border-2 border-rose-400"
              />
              <div className="min-w-0">
                <h2 className="font-semibold text-sm sm:text-base truncate">
                  {peerUser?.name || peerUser?.username || "Friend"}
                </h2>
                <p className="text-xs text-rose-200">
                  {callState === "calling"
                    ? "Calling..."
                    : callState === "ringing"
                    ? "Ringing..."
                    : callState === "connecting"
                    ? "Connecting..."
                    : formatDuration(duration)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {gestureBadge && (
                <span className="text-xs font-bold px-3 py-1 rounded-full bg-rose-500/90 text-white shadow-lg animate-bounce">
                  {gestureBadge}
                </span>
              )}
              <span className="text-xs font-semibold px-3 py-1 rounded-full bg-white/10 text-rose-200 border border-white/15">
                Private Space {callType === "video" ? "Video" : "Audio"}
              </span>
            </div>
          </div>

          {/* Media Stage */}
          <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden">
            {callType === "video" ? (
              <>
                <video
                  ref={remoteVideoRef}
                  autoPlay
                  playsInline
                  className="w-full h-full object-cover"
                />

                {callState !== "connected" && (
                  <div className="absolute inset-0 bg-gradient-to-br from-rose-950/90 via-slate-900/90 to-fuchsia-950/90 flex flex-col items-center justify-center text-white">
                    <div className="relative w-28 h-28 mb-4">
                      <span className="absolute inset-0 rounded-full bg-rose-500/30 animate-ping" />
                      <img
                        src={peerUser?.image || dp}
                        alt={peerUser?.username}
                        className="relative w-28 h-28 rounded-full object-cover border-4 border-rose-300 shadow-2xl"
                      />
                    </div>
                    <h3 className="text-xl font-bold">
                      {peerUser?.name || peerUser?.username}
                    </h3>
                    <p className="text-rose-200 text-sm mt-1">
                      {callState === "calling"
                        ? "Calling..."
                        : callState === "ringing"
                        ? "Ringing..."
                        : "Connecting video..."}
                    </p>
                    <p className="text-white/50 text-xs mt-3">
                      Tip: Show 🫶 heart, ✌️ peace, or 👍 like with your hands!
                    </p>
                  </div>
                )}

                {/* Local Filtered Preview (PiP) */}
                <div className="absolute top-4 right-4 w-28 h-40 sm:w-40 sm:h-52 rounded-2xl overflow-hidden border-2 border-white/80 shadow-2xl bg-slate-900">
                  <video
                    ref={localVideoRef}
                    autoPlay
                    muted
                    playsInline
                    className={`w-full h-full ${
                      isScreenSharing
                        ? "object-contain bg-black"
                        : facingMode === "user"
                        ? "object-cover scale-x-[-1]"
                        : "object-cover"
                    } ${isCameraOff && !isScreenSharing ? "opacity-0" : "opacity-100"}`}
                  />
                  {isCameraOff && !isScreenSharing && (
                    <div className="absolute inset-0 flex items-center justify-center text-white/70 bg-slate-900 text-xs font-medium">
                      Camera Off
                    </div>
                  )}
                  {isScreenSharing ? (
                    <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-emerald-500/90 text-[10px] text-white font-semibold">
                      Sharing Screen
                    </span>
                  ) : (
                    activeFilter !== "normal" &&
                    !isCameraOff && (
                      <span className="absolute bottom-1.5 left-1.5 px-2 py-0.5 rounded-full bg-black/50 backdrop-blur-sm text-[10px] text-white font-medium">
                        {VIDEO_FILTERS.find((f) => f.id === activeFilter)?.emoji}{" "}
                        {VIDEO_FILTERS.find((f) => f.id === activeFilter)?.label}
                      </span>
                    )
                  )}
                </div>
              </>
            ) : (
              <div className="w-full h-full bg-gradient-to-br from-rose-950 via-slate-950 to-fuchsia-950 flex flex-col items-center justify-center text-white px-4">
                <div className="relative w-32 h-32 mb-5">
                  <span className="absolute inset-0 rounded-full bg-rose-500/30 animate-ping" />
                  <img
                    src={peerUser?.image || dp}
                    alt={peerUser?.username}
                    className="relative w-32 h-32 rounded-full object-cover border-4 border-rose-300 shadow-2xl"
                  />
                </div>
                <h3 className="text-2xl font-bold">
                  {peerUser?.name || peerUser?.username}
                </h3>
                <p className="text-rose-200 text-sm mt-2">
                  {callState === "calling"
                    ? "Calling..."
                    : callState === "ringing"
                    ? "Ringing..."
                    : callState === "connecting"
                    ? "Connecting..."
                    : formatDuration(duration)}
                </p>
              </div>
            )}
          </div>

          {/* Bottom Controls + Live Stylish Filter Tray */}
          <div className="relative z-10 pb-6 pt-3 px-4 bg-gradient-to-t from-black/85 via-black/60 to-transparent flex flex-col items-center gap-3">
            {callType === "video" && showFilters && (
              <div className="w-full max-w-2xl bg-black/45 backdrop-blur-md border border-white/15 rounded-2xl p-2 overflow-x-auto">
                <div className="flex items-center gap-2 min-w-max">
                  {VIDEO_FILTERS.map((filter) => {
                    const isActive = activeFilter === filter.id;
                    return (
                      <button
                        key={filter.id}
                        type="button"
                        onClick={() => setActiveFilter(filter.id)}
                        className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap ${
                          isActive
                            ? "bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-md shadow-rose-500/30"
                            : "bg-white/10 hover:bg-white/20 text-white/90"
                        }`}
                      >
                        <span>{filter.emoji}</span>
                        <span>{filter.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-center gap-2.5 sm:gap-4 flex-wrap">
              <button
                type="button"
                onClick={toggleMute}
                title={isMuted ? "Unmute" : "Mute"}
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-lg transition cursor-pointer ${
                  isMuted
                    ? "bg-rose-500 hover:bg-rose-600"
                    : "bg-white/15 hover:bg-white/25 border border-white/20"
                }`}
              >
                {isMuted ? <FaMicrophoneSlash /> : <FaMicrophone />}
              </button>

              <button
                type="button"
                onClick={() => setLiveGirlVoice((prev) => !prev)}
                title={
                  liveGirlVoice
                    ? "Live Girl Voice ON (Real-time)"
                    : "Switch Live Mic to Girl Voice"
                }
                className={`h-12 sm:h-14 px-3.5 rounded-full flex items-center justify-center gap-1.5 text-white text-xs sm:text-sm font-semibold transition cursor-pointer ${
                  liveGirlVoice
                    ? "bg-gradient-to-r from-rose-500 to-fuchsia-500 shadow-lg shadow-rose-500/30"
                    : "bg-white/15 hover:bg-white/25 border border-white/20"
                }`}
              >
                <span>👩</span>
                <span className="hidden sm:inline">
                  {liveGirlVoice ? "Girl Mic ON" : "Girl Mic"}
                </span>
              </button>

              <button
                type="button"
                onClick={handleToggleGeminiSpeakInCall}
                disabled={
                  callState !== "connected" ||
                  aiSpeakState === "converting" ||
                  aiSpeakState === "speaking"
                }
                title="Bol kar Gemini AI natural Girl Voice mein call par sunayein"
                className={`h-12 sm:h-14 px-3.5 rounded-full flex items-center justify-center gap-1.5 text-white text-xs sm:text-sm font-semibold transition cursor-pointer disabled:opacity-45 ${
                  aiSpeakState === "recording"
                    ? "bg-red-500 animate-pulse shadow-lg"
                    : aiSpeakState === "converting" || aiSpeakState === "speaking"
                    ? "bg-fuchsia-600 shadow-lg"
                    : "bg-white/15 hover:bg-fuchsia-500/80 border border-white/20"
                }`}
              >
                <span>✨</span>
                <span>
                  {aiSpeakState === "recording"
                    ? "Send AI"
                    : aiSpeakState === "converting"
                    ? "AI..."
                    : aiSpeakState === "speaking"
                    ? "Speaking..."
                    : "Gemini Girl"}
                </span>
              </button>

              <select
                value={aiVoiceName}
                onChange={(e) => {
                  setAiVoiceName(e.target.value);
                  localStorage.setItem("ps_girl_voice_name", e.target.value);
                }}
                title="Choose Gemini Girl Voice"
                className="h-10 px-2 rounded-xl bg-white/15 border border-white/20 text-white text-xs font-semibold outline-none cursor-pointer"
              >
                {GIRL_VOICE_OPTIONS.map((v) => (
                  <option key={v.id} value={v.id} className="text-slate-900">
                    👩 {v.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={toggleSpeaker}
                title={
                  isSpeakerOn
                    ? "Speaker ON (tap for Phone earpiece)"
                    : "Phone Earpiece (tap for Speaker)"
                }
                className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-lg transition cursor-pointer ${
                  isSpeakerOn
                    ? "bg-rose-500/90 hover:bg-rose-500 shadow-md shadow-rose-500/25"
                    : "bg-white/15 hover:bg-white/25 border border-white/20"
                }`}
              >
                {isSpeakerOn ? <FaVolumeUp /> : <FaMobileAlt />}
              </button>

              {callType === "video" && (
                <>
                  <button
                    type="button"
                    onClick={toggleCamera}
                    title={isCameraOff ? "Turn Camera On" : "Turn Camera Off"}
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-lg transition cursor-pointer ${
                      isCameraOff
                        ? "bg-rose-500 hover:bg-rose-600"
                        : "bg-white/15 hover:bg-white/25 border border-white/20"
                    }`}
                  >
                    {isCameraOff ? <FaVideoSlash /> : <FaVideo />}
                  </button>

                  <button
                    type="button"
                    onClick={switchCamera}
                    disabled={switchingCamera || isCameraOff}
                    title={
                      facingMode === "user"
                        ? "Switch to Rear Camera"
                        : "Switch to Front Camera"
                    }
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-base transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      facingMode === "environment"
                        ? "bg-fuchsia-500 hover:bg-fuchsia-600 shadow-md shadow-fuchsia-500/30"
                        : "bg-white/15 hover:bg-white/25 border border-white/20"
                    }`}
                  >
                    <FaSyncAlt className={switchingCamera ? "animate-spin" : ""} />
                  </button>

                  <button
                    type="button"
                    onClick={toggleScreenShare}
                    disabled={callState !== "connected"}
                    title={
                      isScreenSharing ? "Stop Screen Share" : "Share Screen"
                    }
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                      isScreenSharing
                        ? "bg-emerald-500 hover:bg-emerald-600 shadow-lg shadow-emerald-500/30"
                        : "bg-white/15 hover:bg-white/25 border border-white/20"
                    }`}
                  >
                    <FaDesktop />
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowFilters((prev) => !prev)}
                    title="Stylish Filters"
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-white text-lg transition cursor-pointer ${
                      showFilters || activeFilter !== "normal"
                        ? "bg-gradient-to-br from-rose-500 to-fuchsia-500 shadow-lg shadow-rose-500/30"
                        : "bg-white/15 hover:bg-white/25 border border-white/20"
                    }`}
                  >
                    <FaMagic />
                  </button>

                  <button
                    type="button"
                    onClick={() => setGesturesEnabled((prev) => !prev)}
                    title={
                      gesturesEnabled
                        ? "Hand Gestures ON (🫶 ✌️ 👍)"
                        : "Hand Gestures OFF"
                    }
                    className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full flex items-center justify-center text-lg transition cursor-pointer ${
                      gesturesEnabled
                        ? "bg-pink-500/90 hover:bg-pink-500 text-white shadow-md shadow-pink-500/30"
                        : "bg-white/10 text-white/50 border border-white/15"
                    }`}
                  >
                    🫶
                  </button>

                  <button
                    type="button"
                    onClick={handleManualHeart}
                    title="Send Heart Burst"
                    className="w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-white/15 hover:bg-rose-500 text-rose-300 hover:text-white border border-white/20 flex items-center justify-center text-lg transition active:scale-90 cursor-pointer"
                  >
                    <FaHeart />
                  </button>
                </>
              )}

              <button
                type="button"
                onClick={handleEndCall}
                title="End Call"
                className="w-14 h-14 sm:w-16 sm:h-16 rounded-full bg-red-500 hover:bg-red-600 text-white text-xl flex items-center justify-center shadow-lg shadow-red-500/30 active:scale-95 transition cursor-pointer"
              >
                <FaPhoneSlash />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default VideoCallManager;
