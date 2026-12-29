import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from "react";
import { IoIosArrowRoundBack } from "react-icons/io";
import dp from "../assets/dp.png";
import { useDispatch, useSelector } from "react-redux";
import {
  setCallRequest,
  setOtherUsers,
  setSelectedUser,
} from "../store/reducer/UserSlice";
import { RiEmojiStickerLine, RiSendPlane2Fill } from "react-icons/ri";
import {
  FaImages,
  FaMicrophone,
  FaPhone,
  FaTrash,
  FaUserMinus,
  FaVideo,
} from "react-icons/fa6";
import { FaPen, FaReply, FaTimes } from "react-icons/fa";
import SenderMessage from "./SenderMessage";
import ReceiverMessage from "./ReceiverMessage";
import CallLogMessage from "./CallLogMessage";
import DotRevealMessage from "./DotRevealMessage";
import ImageLightbox from "./ImageLightbox";
import axios from "axios";
import { serverUrl } from "../main";
import { setMessages } from "../store/reducer/MessageSlice";
import { GIRL_VOICE_OPTIONS } from "../utils/girlVoiceProcessor";

const EmojiPicker = lazy(() => import("emoji-picker-react"));

const formatMessageTime = (isoDate) => {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

const formatRecordTimer = (sec = 0) => {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s.toString().padStart(2, "0")}`;
};

const getReplyLabel = (msg) => {
  if (!msg) return "";
  if (msg.isDeletedForEveryone) return "Message deleted";
  if (msg.messageType === "audio" || msg.audio) return "🎤 Voice note";
  if (msg.messageType === "call") return msg.message || "Call";
  if (msg.message) return msg.message;
  if (msg.image) return "📷 Photo";
  return "";
};

const Message = () => {
  const { selectedUser, userData, socket, onlineUsers, otherUsers } = useSelector(
    (state) => state.user
  );
  const currentUser = userData?.user || userData;
  const myId = String(currentUser?._id || "");
  const isAdmin = currentUser?.role === "admin";

  const { messages } = useSelector((state) => state.message);

  const dispatch = useDispatch();

  const [showPicker, setShowPicker] = useState(false);
  const [input, setInput] = useState("");
  const [frontendImage, setFrontendImage] = useState(null);
  const [backendImage, setBackendImage] = useState(null);

  // Reply & Edit state
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMsg, setEditingMsg] = useState(null);
  const [highlightedId, setHighlightedId] = useState(null);
  const [lightboxPhoto, setLightboxPhoto] = useState(null);

  // Typing indicator state
  const [isPeerTyping, setIsPeerTyping] = useState(false);
  const typingTimeoutRef = useRef(null);
  const isTypingSentRef = useRef(false);

  // Voice Note recording state
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [girlVoiceMode, setGirlVoiceMode] = useState(
    () => localStorage.getItem("ps_girl_voice_mode") === "true"
  );
  const [girlVoiceName, setGirlVoiceName] = useState(
    () => localStorage.getItem("ps_girl_voice_name") || "Aoede"
  );
  const [voiceError, setVoiceError] = useState("");
  const mediaRecorderRef = useRef(null);
  const audioChunksRef = useRef([]);
  const recordStreamRef = useRef(null);
  const recordTimerRef = useRef(null);
  const recordStartRef = useRef(0);
  const shouldSendVoiceRef = useRef(false);
  const girlVoiceModeRef = useRef(girlVoiceMode);
  const girlVoiceNameRef = useRef(girlVoiceName);

  useEffect(() => {
    girlVoiceModeRef.current = girlVoiceMode;
    localStorage.setItem("ps_girl_voice_mode", String(girlVoiceMode));
  }, [girlVoiceMode]);

  useEffect(() => {
    girlVoiceNameRef.current = girlVoiceName;
    localStorage.setItem("ps_girl_voice_name", girlVoiceName);
  }, [girlVoiceName]);

  const image = useRef(null);
  const inputRef = useRef(null);
  const scrollContainerRef = useRef(null);
  const lastScrolledChatIdRef = useRef(null);
  const prevMsgCountRef = useRef(0);
  const messagesRef = useRef(messages);
  const otherUsersRef = useRef(otherUsers);
  const selectedUserRef = useRef(selectedUser);

  const scrollToBottom = useCallback((smooth = true) => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (smooth) {
      el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    } else {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  const handleMediaLoad = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const distFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distFromBottom < 260) {
      el.scrollTop = el.scrollHeight;
    }
  }, []);

  // Single smart scroll controller (avoids per-message scrollIntoView thrashing)
  useEffect(() => {
    const chatId = selectedUser?._id ? String(selectedUser._id) : null;
    if (!chatId) {
      lastScrolledChatIdRef.current = null;
      prevMsgCountRef.current = 0;
      return;
    }

    const count = messages?.length || 0;
    const isNewChat = lastScrolledChatIdRef.current !== chatId;

    if (isNewChat) {
      if (count > 0) {
        lastScrolledChatIdRef.current = chatId;
        prevMsgCountRef.current = count;
        requestAnimationFrame(() => scrollToBottom(false));
      }
      return;
    }

    if (count > prevMsgCountRef.current || isPeerTyping) {
      const el = scrollContainerRef.current;
      const distFromBottom = el
        ? el.scrollHeight - el.scrollTop - el.clientHeight
        : 0;
      const lastMsg = count > 0 ? messages[count - 1] : null;
      const isMine = lastMsg && String(lastMsg.sender) === myId;
      if (isMine || distFromBottom < 240) {
        requestAnimationFrame(() => scrollToBottom(true));
      }
    }
    prevMsgCountRef.current = count;
  }, [selectedUser?._id, messages, isPeerTyping, myId, scrollToBottom]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {
    otherUsersRef.current = otherUsers;
  }, [otherUsers]);

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  const stopTypingEmit = useCallback(() => {
    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = null;
    }
    if (isTypingSentRef.current && socket && selectedUserRef.current?._id) {
      socket.emit("typing:stop", { to: selectedUserRef.current._id });
      isTypingSentRef.current = false;
    }
  }, [socket]);

  const updateSidebarPreview = useCallback(
    (friendId, preview, timestamp) => {
      const list = otherUsersRef.current;
      if (!list) return;
      const updated = list
        .map((u) =>
          String(u._id) === String(friendId)
            ? {
                ...u,
                lastMessage: preview,
                lastMessageAt: timestamp || new Date().toISOString(),
              }
            : u
        )
        .sort((a, b) => {
          const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
          const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
          return tB - tA;
        });
      dispatch(setOtherUsers(updated));
    },
    [dispatch]
  );

  // Reset per-chat states when switching friend
  useEffect(() => {
    setReplyingTo(null);
    setEditingMsg(null);
    setIsPeerTyping(false);
    setShowPicker(false);
    setInput("");
    setFrontendImage(null);
    setBackendImage(null);
    return () => {
      stopTypingEmit();
    };
  }, [selectedUser?._id, stopTypingEmit]);

  const handleImage = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    setEditingMsg(null);
    setBackendImage(file);
    setFrontendImage(URL.createObjectURL(file));
  };

  const handleInputChange = (e) => {
    const value = e.target.value;
    setInput(value);

    if (!socket || !selectedUser?._id || editingMsg) return;

    if (value.trim()) {
      if (!isTypingSentRef.current) {
        socket.emit("typing:start", { to: selectedUser._id });
        isTypingSentRef.current = true;
      }
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        stopTypingEmit();
      }, 1500);
    } else {
      stopTypingEmit();
    }
  };

  const handleSendMessage = async (e) => {
    e.preventDefault();
    stopTypingEmit();

    // Edit existing message
    if (editingMsg) {
      if (!input.trim()) return;
      try {
        const res = await axios.put(
          `${serverUrl}/api/message/edit/${editingMsg._id}`,
          { message: input.trim() },
          { withCredentials: true }
        );
        dispatch(
          setMessages(
            messages.map((m) =>
              m._id === editingMsg._id
                ? {
                    ...m,
                    message: res.data.message,
                    isEdited: true,
                    editedAt: res.data.editedAt,
                  }
                : m
            )
          )
        );
        setEditingMsg(null);
        setInput("");
      } catch (error) {
        console.log(error);
      }
      return;
    }

    if (input.length === 0 && backendImage == null) {
      return null;
    }

    const targetId = selectedUser._id;
    const textValue = input;
    const imageFile = backendImage;
    const replyTarget = replyingTo;

    // Optimistic instant send for text messages so typing -> sending feels instantaneous
    if (!imageFile && textValue.length > 0) {
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const nowIso = new Date().toISOString();
      const optimisticMsg = {
        _id: tempId,
        sender: myId,
        reciver: targetId,
        message: textValue,
        image: "",
        audio: "",
        messageType: "text",
        replyTo: replyTarget || null,
        status: "sent",
        isRevealed: false,
        createdAt: nowIso,
      };

      dispatch(setMessages([...messagesRef.current, optimisticMsg]));
      updateSidebarPreview(targetId, textValue, nowIso);
      setInput("");
      setReplyingTo(null);
      setShowPicker(false);

      try {
        const formData = new FormData();
        formData.append("message", textValue);
        if (replyTarget?._id) {
          formData.append("replyTo", replyTarget._id);
        }

        const result = await axios.post(
          `${serverUrl}/api/message/send/${targetId}`,
          formData,
          {
            withCredentials: true,
          }
        );

        dispatch(
          setMessages(
            messagesRef.current.map((m) => (m._id === tempId ? result.data : m))
          )
        );
      } catch (error) {
        console.log(error);
        dispatch(
          setMessages(messagesRef.current.filter((m) => m._id !== tempId))
        );
        setInput((prev) => prev || textValue);
      }
      return;
    }

    try {
      const formData = new FormData();
      formData.append("message", textValue);

      if (imageFile) {
        formData.append("image", imageFile);
      }

      if (replyTarget?._id) {
        formData.append("replyTo", replyTarget._id);
      }

      const result = await axios.post(
        `${serverUrl}/api/message/send/${targetId}`,
        formData,
        {
          withCredentials: true,
        }
      );

      dispatch(setMessages([...messagesRef.current, result.data]));

      const preview = result.data.message || (result.data.image ? "Photo" : "");
      updateSidebarPreview(targetId, preview, result.data.createdAt);

      setInput("");
      setReplyingTo(null);
      setFrontendImage(null);
      setBackendImage(null);
      setShowPicker(false);

      if (image.current) {
        image.current.value = "";
      }
    } catch (error) {
      console.log(error);
    }
  };

  // ===== Voice Note Recording =====
  const cleanupRecording = () => {
    if (recordTimerRef.current) {
      clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    if (recordStreamRef.current) {
      recordStreamRef.current.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    }
    mediaRecorderRef.current = null;
    audioChunksRef.current = [];
    setIsRecording(false);
    setRecordSeconds(0);
  };

  const handleStartRecording = async () => {
    if (isRecording || !selectedUser?._id) return;
    setEditingMsg(null);
    setShowPicker(false);

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;

      const mimeType = MediaRecorder.isTypeSupported("audio/webm")
        ? "audio/webm"
        : MediaRecorder.isTypeSupported("audio/mp4")
        ? "audio/mp4"
        : "";

      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      shouldSendVoiceRef.current = false;
      recordStartRef.current = Date.now();

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const shouldSend = shouldSendVoiceRef.current;
        const durationSec = Math.max(
          1,
          Math.round((Date.now() - recordStartRef.current) / 1000)
        );
        const type = recorder.mimeType || "audio/webm";
        const ext = type.includes("mp4") ? "m4a" : "webm";
        const blob = new Blob(audioChunksRef.current, { type });
        const targetId = selectedUserRef.current?._id;
        const replyId = replyingTo?._id;

        cleanupRecording();

        if (!shouldSend || blob.size === 0 || !targetId) return;

        setSendingVoice(true);
        setVoiceError("");
        try {
          const formData = new FormData();
          formData.append("audio", blob, `voice-note.${ext}`);
          formData.append("audioDuration", String(durationSec));
          if (girlVoiceModeRef.current) {
            formData.append("voiceMode", "girl");
            formData.append("voiceName", girlVoiceNameRef.current || "Aoede");
          }
          if (replyId) formData.append("replyTo", replyId);

          const res = await axios.post(
            `${serverUrl}/api/message/send/${targetId}`,
            formData,
            { withCredentials: true }
          );

          dispatch(setMessages([...messagesRef.current, res.data]));
          updateSidebarPreview(targetId, "Voice note", res.data.createdAt);
          setReplyingTo(null);
        } catch (err) {
          console.log("Voice note upload error:", err);
          const errMsg =
            err?.response?.data?.message ||
            "Voice note send nahi ho paya, dubara try karein.";
          setVoiceError(errMsg);
          setTimeout(() => setVoiceError(""), 5000);
        } finally {
          setSendingVoice(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setRecordSeconds(0);

      recordTimerRef.current = setInterval(() => {
        setRecordSeconds((prev) => prev + 1);
      }, 1000);
    } catch (err) {
      console.log("Microphone access denied:", err);
      cleanupRecording();
    }
  };

  const handleCancelRecording = () => {
    shouldSendVoiceRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const handleSendRecording = () => {
    shouldSendVoiceRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  useEffect(() => {
    return () => {
      shouldSendVoiceRef.current = false;
      cleanupRecording();
    };
  }, []);

  const handleJumpToMessage = (messageId) => {
    if (!messageId) return;
    const el = document.getElementById(`msg-${messageId}`);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedId(String(messageId));
    setTimeout(() => setHighlightedId(null), 1500);
  };

  const handleStartReply = (mess) => {
    setEditingMsg(null);
    setReplyingTo(mess);
    inputRef.current?.focus();
  };

  const handleStartEdit = (mess) => {
    setReplyingTo(null);
    setFrontendImage(null);
    setBackendImage(null);
    setEditingMsg(mess);
    setInput(mess.message || "");
    inputRef.current?.focus();
  };

  const onEmojiClick = (emojiData) => {
    setInput((prevInput) => prevInput + emojiData.emoji);
  };

  const handleRemoveFriend = async () => {
    if (!selectedUser?._id) return;
    if (
      !window.confirm(
        `Remove @${selectedUser.username} from friends? Chat will be locked again.`
      )
    ) {
      return;
    }

    try {
      await axios.delete(`${serverUrl}/api/user/friends/${selectedUser._id}`, {
        withCredentials: true,
      });
      dispatch(
        setOtherUsers(
          (otherUsers || []).filter((u) => u._id !== selectedUser._id)
        )
      );
      dispatch(setSelectedUser(null));
      dispatch(setMessages([]));
    } catch (error) {
      console.log(error);
    }
  };

  const handleDeleteForMe = async (messageId) => {
    try {
      await axios.delete(
        `${serverUrl}/api/message/delete-for-me/${messageId}`,
        { withCredentials: true }
      );
      dispatch(setMessages(messages.filter((m) => m._id !== messageId)));
    } catch (error) {
      console.log(error);
    }
  };

  const handleDeleteForEveryone = async (messageId) => {
    if (!window.confirm("Delete this message for everyone?")) return;
    try {
      await axios.delete(
        `${serverUrl}/api/message/delete-for-everyone/${messageId}`,
        { withCredentials: true }
      );
      dispatch(
        setMessages(
          messages.map((m) =>
            m._id === messageId
              ? {
                  ...m,
                  isDeletedForEveryone: true,
                  message: "",
                  image: "",
                  audio: "",
                }
              : m
          )
        )
      );
    } catch (error) {
      console.log(error);
    }
  };

  const handleAdminDelete = async (messageId) => {
    if (
      !window.confirm(
        "ADMIN: Permanently delete this message from the MongoDB database?"
      )
    ) {
      return;
    }
    try {
      await axios.delete(`${serverUrl}/api/message/admin/${messageId}`, {
        withCredentials: true,
      });
      dispatch(setMessages(messages.filter((m) => m._id !== messageId)));
    } catch (error) {
      console.log(error);
    }
  };

  const expiryTimersRef = useRef({});

  useEffect(() => {
    return () => {
      Object.values(expiryTimersRef.current).forEach(clearTimeout);
      expiryTimersRef.current = {};
    };
  }, []);

  const scheduleLocalExpiry = useCallback(
    (messageId, remainingMs) => {
      const id = String(messageId);
      if (expiryTimersRef.current[id]) {
        clearTimeout(expiryTimersRef.current[id]);
      }
      const delay = Math.max(0, Number(remainingMs) || 30000);
      expiryTimersRef.current[id] = setTimeout(() => {
        delete expiryTimersRef.current[id];
        dispatch(
          setMessages(
            messagesRef.current.filter((m) => String(m._id) !== id)
          )
        );
      }, delay);
    },
    [dispatch]
  );

  const handleRevealMessage = async (messageId) => {
    const applyRevealed = (revealedMsg) => {
      const ms =
        typeof revealedMsg.remainingMs === "number"
          ? revealedMsg.remainingMs
          : 30000;
      const localExpiresAt = new Date(Date.now() + ms).toISOString();

      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m._id) === String(messageId)
              ? { ...revealedMsg, expiresAt: localExpiresAt }
              : m
          )
        )
      );
      scheduleLocalExpiry(messageId, ms);
    };

    // Fast path: reveal over already-open WebSocket (<10ms)
    if (socket?.connected) {
      socket.emit("message:reveal", { messageId }, (resp) => {
        if (resp?.ok && resp.data) {
          applyRevealed(resp.data);
        } else if (resp?.expired || resp?.status === 410) {
          dispatch(
            setMessages(
              messagesRef.current.filter(
                (m) => String(m._id) !== String(messageId)
              )
            )
          );
        }
      });
      return;
    }

    // Fallback HTTP path if socket is momentarily disconnected
    try {
      const res = await axios.post(
        `${serverUrl}/api/message/reveal/${messageId}`,
        {},
        { withCredentials: true }
      );
      applyRevealed(res.data);
    } catch (error) {
      if (error?.response?.status === 410) {
        dispatch(
          setMessages(
            messagesRef.current.filter(
              (m) => String(m._id) !== String(messageId)
            )
          )
        );
      } else {
        console.log("Reveal message error:", error);
      }
    }
  };

  const handleMessageExpired = useCallback(
    (messageId) => {
      const remaining = messagesRef.current.filter(
        (m) => String(m._id) !== String(messageId)
      );
      if (remaining.length !== messagesRef.current.length) {
        dispatch(setMessages(remaining));
      }
    },
    [dispatch]
  );

  // Mark incoming messages as SEEN when opening a friend's chat
  useEffect(() => {
    if (!selectedUser?._id || selectedUser.isFriend === false) return;

    axios
      .put(
        `${serverUrl}/api/message/seen/${selectedUser._id}`,
        {},
        { withCredentials: true }
      )
      .catch(() => {});
  }, [selectedUser]);

  useEffect(() => {
    if (!socket || !selectedUser?._id) return;

    const handleNewMessage = (mess) => {
      const belongsToOpenChat =
        String(mess.sender) === String(selectedUser._id) ||
        String(mess.reciver) === String(selectedUser._id);

      if (!belongsToOpenChat) return;
      if (messagesRef.current.some((m) => m._id === mess._id)) return;

      dispatch(setMessages([...messagesRef.current, mess]));

      if (String(mess.sender) === String(selectedUser._id)) {
        setIsPeerTyping(false);
      }
    };

    const handleMessageEdited = ({ messageId, message: newText, editedAt }) => {
      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m._id) === String(messageId)
              ? { ...m, message: newText, isEdited: true, editedAt }
              : m
          )
        )
      );
    };

    const handleMessagesDelivered = ({ by }) => {
      if (String(by) !== String(selectedUser._id)) return;
      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m.reciver) === String(by) && m.status === "sent"
              ? { ...m, status: "delivered" }
              : m
          )
        )
      );
    };

    const handleMessagesSeen = ({ by }) => {
      if (String(by) !== String(selectedUser._id)) return;
      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m.reciver) === String(by) && m.status !== "seen"
              ? { ...m, status: "seen" }
              : m
          )
        )
      );
    };

    const handleDeletedForEveryone = ({ messageId }) => {
      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m._id) === String(messageId)
              ? {
                  ...m,
                  isDeletedForEveryone: true,
                  message: "",
                  image: "",
                  audio: "",
                }
              : m
          )
        )
      );
    };

    const handlePermanentlyDeleted = ({ messageId }) => {
      dispatch(
        setMessages(
          messagesRef.current.filter(
            (m) => String(m._id) !== String(messageId)
          )
        )
      );
    };

    const handleAllMessagesCleared = () => {
      dispatch(setMessages([]));
    };

    const handleMessageRevealed = ({
      messageId,
      revealedAt,
      expiresAt,
      remainingMs,
    }) => {
      const ms = typeof remainingMs === "number" ? remainingMs : 30000;
      const localExpiresAt = new Date(Date.now() + ms).toISOString();

      dispatch(
        setMessages(
          messagesRef.current.map((m) =>
            String(m._id) === String(messageId)
              ? {
                  ...m,
                  isRevealed: true,
                  revealedAt,
                  expiresAt: localExpiresAt || expiresAt,
                  status: "seen",
                }
              : m
          )
        )
      );
      scheduleLocalExpiry(messageId, ms);
    };

    const handleSocketMessageExpired = ({ messageId }) => {
      const id = String(messageId);
      if (expiryTimersRef.current[id]) {
        clearTimeout(expiryTimersRef.current[id]);
        delete expiryTimersRef.current[id];
      }
      dispatch(
        setMessages(
          messagesRef.current.filter((m) => String(m._id) !== id)
        )
      );
    };

    const handleTypingStart = ({ from }) => {
      if (String(from) === String(selectedUser._id)) {
        setIsPeerTyping(true);
      }
    };

    const handleTypingStop = ({ from }) => {
      if (String(from) === String(selectedUser._id)) {
        setIsPeerTyping(false);
      }
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("messageEdited", handleMessageEdited);
    socket.on("messagesDelivered", handleMessagesDelivered);
    socket.on("messagesSeen", handleMessagesSeen);
    socket.on("messageDeletedForEveryone", handleDeletedForEveryone);
    socket.on("messagePermanentlyDeleted", handlePermanentlyDeleted);
    socket.on("allMessagesCleared", handleAllMessagesCleared);
    socket.on("messageRevealed", handleMessageRevealed);
    socket.on("messageExpired", handleSocketMessageExpired);
    socket.on("typing:start", handleTypingStart);
    socket.on("typing:stop", handleTypingStop);

    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("messageEdited", handleMessageEdited);
      socket.off("messagesDelivered", handleMessagesDelivered);
      socket.off("messagesSeen", handleMessagesSeen);
      socket.off("messageDeletedForEveryone", handleDeletedForEveryone);
      socket.off("messagePermanentlyDeleted", handlePermanentlyDeleted);
      socket.off("allMessagesCleared", handleAllMessagesCleared);
      socket.off("messageRevealed", handleMessageRevealed);
      socket.off("messageExpired", handleSocketMessageExpired);
      socket.off("typing:start", handleTypingStart);
      socket.off("typing:stop", handleTypingStop);
    };
  }, [socket, dispatch, selectedUser]);

  return (
    <main
      className={`${
        selectedUser ? "flex" : "hidden"
      } sm:flex flex-1 h-full flex-col bg-rose-50`}
    >
      {selectedUser && (
        <>
          {/* Header */}
          <div className="h-16 sm:h-[72px] px-3 sm:px-5 bg-white border-b border-rose-100 flex items-center gap-3 shadow-[0_1px_8px_rgba(244,63,94,0.06)]">
            <div
              className="shrink-0 w-10 h-10 flex items-center justify-center rounded-full hover:bg-rose-50 transition cursor-pointer"
              onClick={() => dispatch(setSelectedUser(null))}
            >
              <IoIosArrowRoundBack className="text-rose-500 text-4xl" />
            </div>

            <div className="flex items-center gap-3 min-w-0">
              <div
                className="relative shrink-0 cursor-pointer"
                onClick={() =>
                  setLightboxPhoto({
                    src: selectedUser?.image || dp,
                    title: selectedUser?.name || selectedUser?.username,
                    subtitle: `@${selectedUser?.username || "user"}`,
                  })
                }
                title="Tap to view & zoom profile photo"
              >
                <img
                  src={selectedUser?.image || dp}
                  alt="profile"
                  className="w-10 h-10 sm:w-11 sm:h-11 rounded-full object-cover ring-2 ring-rose-100 hover:ring-rose-300 transition"
                />

                {onlineUsers?.includes(selectedUser._id) && (
                  <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-400 rounded-full border-2 border-white" />
                )}
              </div>

              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-semibold text-slate-800 truncate">
                  {selectedUser?.name || selectedUser?.username || "user"}
                </h2>

                {isPeerTyping ? (
                  <p className="text-xs font-semibold text-rose-500 animate-pulse">
                    typing...
                  </p>
                ) : (
                  onlineUsers?.includes(selectedUser._id) && (
                    <p className="text-xs text-rose-400">Online</p>
                  )
                )}
              </div>
            </div>

            {/* Call & Remove Friend Actions */}
            <div className="ml-auto flex items-center gap-1">
              <button
                type="button"
                onClick={() =>
                  dispatch(
                    setCallRequest({ user: selectedUser, callType: "audio" })
                  )
                }
                title="Audio call"
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-50 transition cursor-pointer"
              >
                <FaPhone className="text-sm" />
              </button>

              <button
                type="button"
                onClick={() =>
                  dispatch(
                    setCallRequest({ user: selectedUser, callType: "video" })
                  )
                }
                title="Video call"
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-rose-500 hover:bg-rose-50 transition cursor-pointer"
              >
                <FaVideo className="text-base" />
              </button>

              <button
                type="button"
                onClick={handleRemoveFriend}
                title="Remove friend & lock chat"
                className="shrink-0 w-9 h-9 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-rose-50 transition cursor-pointer"
              >
                <FaUserMinus />
              </button>
            </div>
          </div>

          {/* Message Area */}
          <div className="relative flex flex-col flex-1 min-h-0 bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50">
            <div ref={scrollContainerRef} className="flex-1 min-h-0 overflow-y-auto">
              <div className="p-3 sm:p-4 md:p-5 space-y-3 sm:space-y-4">
                {messages?.map((mess) => {
                  const isSender = String(mess.sender) === myId;
                  const isHighlighted =
                    highlightedId && String(mess._id) === highlightedId;

                  // Receiver sees ONLY "." for text, emoji, photo, voice note & VC logs until clicked
                  if (
                    !isSender &&
                    !mess.isDeletedForEveryone &&
                    (mess.isHiddenForReceiver || !mess.isRevealed)
                  ) {
                    return (
                      <DotRevealMessage
                        key={mess._id}
                        time={formatMessageTime(mess.createdAt)}
                        onReveal={() => handleRevealMessage(mess._id)}
                      />
                    );
                  }

                  if (mess.messageType === "call") {
                    return (
                      <CallLogMessage
                        key={mess._id}
                        isSender={isSender}
                        callInfo={mess.callInfo}
                        createdAt={mess.createdAt}
                        expiresAt={mess.expiresAt}
                        remainingMs={mess.remainingMs}
                        onExpired={() => handleMessageExpired(mess._id)}
                        onCallAgain={(callType) =>
                          dispatch(
                            setCallRequest({ user: selectedUser, callType })
                          )
                        }
                      />
                    );
                  }

                  return isSender ? (
                    <SenderMessage
                      key={mess._id}
                      id={mess._id}
                      image={mess.image}
                      audio={mess.audio}
                      audioDuration={mess.audioDuration}
                      message={mess.message}
                      time={formatMessageTime(mess.createdAt)}
                      status={mess.status}
                      isRevealed={mess.isRevealed}
                      expiresAt={mess.expiresAt}
                      remainingMs={mess.remainingMs}
                      replyTo={mess.replyTo}
                      isEdited={mess.isEdited}
                      isDeletedForEveryone={mess.isDeletedForEveryone}
                      isHighlighted={isHighlighted}
                      isAdmin={isAdmin}
                      onExpired={() => handleMessageExpired(mess._id)}
                      onReply={() => handleStartReply(mess)}
                      onEdit={() => handleStartEdit(mess)}
                      onImageClick={(photo) => setLightboxPhoto(photo)}
                      onMediaLoad={handleMediaLoad}
                      onJumpToMessage={handleJumpToMessage}
                      onDeleteForMe={() => handleDeleteForMe(mess._id)}
                      onDeleteForEveryone={() =>
                        handleDeleteForEveryone(mess._id)
                      }
                      onAdminDelete={() => handleAdminDelete(mess._id)}
                    />
                  ) : (
                    <ReceiverMessage
                      key={mess._id}
                      id={mess._id}
                      image={mess.image}
                      audio={mess.audio}
                      audioDuration={mess.audioDuration}
                      message={mess.message}
                      time={formatMessageTime(mess.createdAt)}
                      expiresAt={mess.expiresAt}
                      remainingMs={mess.remainingMs}
                      replyTo={mess.replyTo}
                      isEdited={mess.isEdited}
                      isDeletedForEveryone={mess.isDeletedForEveryone}
                      isHighlighted={isHighlighted}
                      isAdmin={isAdmin}
                      onExpired={() => handleMessageExpired(mess._id)}
                      onReply={() => handleStartReply(mess)}
                      onImageClick={(photo) => setLightboxPhoto(photo)}
                      onMediaLoad={handleMediaLoad}
                      onJumpToMessage={handleJumpToMessage}
                      onDeleteForMe={() => handleDeleteForMe(mess._id)}
                      onAdminDelete={() => handleAdminDelete(mess._id)}
                    />
                  );
                })}

                {/* Live Typing Bubble */}
                {isPeerTyping && (
                  <div className="flex items-end gap-2 px-2 sm:px-3 md:px-4">
                    <img
                      src={selectedUser?.image || dp}
                      alt="typing"
                      className="w-7 h-7 sm:w-8 sm:h-8 rounded-full object-cover ring-2 ring-white shadow-sm"
                    />
                    <div className="bg-white border border-rose-100 rounded-[20px] rounded-bl-[6px] px-4 py-3 shadow-sm flex items-center gap-1">
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce [animation-delay:0ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce [animation-delay:150ms]" />
                      <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce [animation-delay:300ms]" />
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Emoji Picker */}
            {showPicker && (
              <div className="absolute z-50 bottom-[10px] left-2 right-2 sm:left-4 sm:right-auto w-auto sm:w-[350px] md:w-[380px] max-w-[calc(100%-16px)]">
                <div className="w-full overflow-hidden rounded-2xl shadow-xl border border-rose-100 bg-white">
                  <Suspense
                    fallback={
                      <div className="h-[300px] flex items-center justify-center text-xs text-rose-400">
                        Loading emojis...
                      </div>
                    }
                  >
                    <EmojiPicker
                      width="100%"
                      height={window.innerWidth < 640 ? 300 : 330}
                      onEmojiClick={onEmojiClick}
                    />
                  </Suspense>
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* No Selected User */}
      {!selectedUser && (
        <div className="flex-1 flex items-center justify-center px-6 bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50">
          <div className="text-center">
            <div className="mx-auto mb-6 w-20 h-20 rounded-[28px] bg-white border border-rose-100 shadow-sm flex items-center justify-center">
              <span className="text-4xl">💗</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold text-slate-800 tracking-tight">
              Welcome to <span className="text-rose-500">Private Space</span>
            </h1>

            <p className="mt-3 text-sm sm:text-base text-slate-500 max-w-sm mx-auto leading-relaxed">
              Chat with your friends and stay connected.
              <br />
              <span className="text-rose-400">
                Select a conversation to start chatting 💕
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Input Area */}
      {selectedUser && (
        <div className="p-3 border-t border-rose-100 bg-white shadow-[0_-2px_12px_rgba(244,63,94,0.05)]">
          {/* Reply Banner */}
          {replyingTo && (
            <div className="mb-2 flex items-center justify-between gap-2 bg-rose-50/90 border border-rose-100 border-l-4 border-l-rose-500 rounded-xl px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-rose-500 flex items-center gap-1">
                  <FaReply className="text-[10px]" />
                  Replying to{" "}
                  {String(replyingTo.sender) === myId
                    ? "yourself"
                    : selectedUser?.name || selectedUser?.username}
                </p>
                <p className="text-xs text-slate-600 truncate">
                  {getReplyLabel(replyingTo)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="shrink-0 w-7 h-7 rounded-full hover:bg-rose-100 text-slate-400 hover:text-rose-500 flex items-center justify-center transition cursor-pointer"
              >
                <FaTimes className="text-xs" />
              </button>
            </div>
          )}

          {/* Edit Banner */}
          {editingMsg && (
            <div className="mb-2 flex items-center justify-between gap-2 bg-amber-50 border border-amber-200 border-l-4 border-l-amber-500 rounded-xl px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="text-[11px] font-bold text-amber-700 flex items-center gap-1">
                  <FaPen className="text-[10px]" />
                  Editing message
                </p>
                <p className="text-xs text-slate-600 truncate">
                  {editingMsg.message}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingMsg(null);
                  setInput("");
                }}
                className="shrink-0 w-7 h-7 rounded-full hover:bg-amber-100 text-slate-400 hover:text-amber-700 flex items-center justify-center transition cursor-pointer"
              >
                <FaTimes className="text-xs" />
              </button>
            </div>
          )}

          {/* Image Preview */}
          {frontendImage && (
            <div className="mb-2 relative w-fit">
              <img
                src={frontendImage}
                alt="preview"
                className="w-20 h-20 sm:w-24 sm:h-24 object-cover rounded-2xl border border-rose-100"
              />

              <button
                type="button"
                onClick={() => {
                  setFrontendImage(null);
                  setBackendImage(null);
                  if (image.current) image.current.value = "";
                }}
                className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-rose-500 text-white text-xs flex items-center justify-center hover:bg-rose-600 transition cursor-pointer"
              >
                ✕
              </button>
            </div>
          )}

          {/* Voice Error Toast */}
          {voiceError && (
            <div className="mb-2 px-3 py-2 rounded-xl bg-red-50 border border-red-200 text-xs text-red-600 font-medium">
              {voiceError}
            </div>
          )}

          {/* Gemini AI Girl Voice Bar */}
          {!editingMsg && (isRecording || girlVoiceMode || input.length === 0) && (
            <div className="mb-2 flex items-center justify-between gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setGirlVoiceMode((prev) => !prev)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-semibold flex items-center gap-1.5 border transition cursor-pointer ${
                  girlVoiceMode
                    ? "bg-gradient-to-r from-rose-500 to-fuchsia-500 text-white border-rose-400 shadow-sm"
                    : "bg-rose-50/70 text-slate-600 border-rose-100 hover:border-rose-300"
                }`}
              >
                <span>👩</span>
                <span>
                  {girlVoiceMode
                    ? "AI Girl Voice: ON"
                    : "Girl Voice Mode (Gemini AI)"}
                </span>
              </button>

              {girlVoiceMode && (
                <div className="flex items-center gap-1">
                  {GIRL_VOICE_OPTIONS.map((v) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setGirlVoiceName(v.id)}
                      className={`px-2 py-0.5 rounded-lg text-[10px] font-semibold transition cursor-pointer ${
                        girlVoiceName === v.id
                          ? "bg-rose-500 text-white"
                          : "bg-rose-50 text-rose-500 hover:bg-rose-100"
                      }`}
                    >
                      {v.label}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Recording Mode Bar */}
          {isRecording ? (
            <div className="flex items-center gap-3 bg-rose-50 border border-rose-200 rounded-2xl px-4 py-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-red-500 animate-pulse shrink-0" />
              <span className="font-mono text-sm font-bold text-rose-600">
                {formatRecordTimer(recordSeconds)}
              </span>
              <span className="text-xs text-slate-500 flex-1 truncate">
                {girlVoiceMode
                  ? `Recording for Girl Voice (${girlVoiceName})...`
                  : "Recording voice note..."}
              </span>

              <button
                type="button"
                onClick={handleCancelRecording}
                title="Cancel recording"
                className="w-9 h-9 rounded-full bg-white hover:bg-rose-100 text-slate-500 hover:text-rose-500 border border-rose-200 flex items-center justify-center transition cursor-pointer"
              >
                <FaTrash className="text-xs" />
              </button>

              <button
                type="button"
                onClick={handleSendRecording}
                title="Send voice note"
                className="w-10 h-10 rounded-full bg-rose-500 hover:bg-rose-600 text-white flex items-center justify-center shadow-sm transition cursor-pointer"
              >
                <RiSendPlane2Fill className="text-lg" />
              </button>
            </div>
          ) : (
            <form
              className="flex items-center gap-1.5 sm:gap-2"
              onSubmit={handleSendMessage}
            >
              {/* Emoji */}
              <button
                type="button"
                className="shrink-0 text-slate-400 hover:text-rose-500 hover:bg-rose-50 text-xl p-2 rounded-xl transition cursor-pointer"
                onClick={() => setShowPicker((prev) => !prev)}
              >
                <RiEmojiStickerLine />
              </button>

              {/* Image */}
              {!editingMsg && (
                <button
                  type="button"
                  className="shrink-0 text-slate-400 hover:text-rose-500 hover:bg-rose-50 text-xl p-2 rounded-xl transition cursor-pointer"
                  onClick={() => image.current.click()}
                >
                  <FaImages />
                </button>
              )}

              <input
                type="file"
                accept="image/*"
                ref={image}
                hidden
                onChange={handleImage}
              />

              {/* Message Input */}
              <input
                ref={inputRef}
                type="text"
                placeholder={
                  editingMsg
                    ? "Edit your message..."
                    : sendingVoice
                    ? girlVoiceMode
                      ? "Converting to Gemini Girl Voice..."
                      : "Sending voice note..."
                    : girlVoiceMode
                    ? "Tap mic & speak (sends in Girl Voice)..."
                    : "Write something..."
                }
                disabled={sendingVoice}
                className="min-w-0 flex-1 bg-rose-50/60 border border-rose-100 rounded-2xl px-3 sm:px-4 py-3 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition disabled:opacity-60"
                onChange={handleInputChange}
                value={input}
              />

              {/* Send or Voice Note Mic */}
              {input.length > 0 || backendImage != null || editingMsg ? (
                <button
                  type="submit"
                  className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 bg-rose-500 hover:bg-rose-600 text-white rounded-2xl shadow-sm shadow-rose-200 transition flex items-center justify-center cursor-pointer"
                >
                  <RiSendPlane2Fill className="text-xl" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleStartRecording}
                  disabled={sendingVoice}
                  title={
                    girlVoiceMode
                      ? "Record & convert to Gemini Girl Voice"
                      : "Record voice note"
                  }
                  className={`w-11 h-11 sm:w-12 sm:h-12 shrink-0 text-white rounded-2xl shadow-sm shadow-rose-200 transition flex items-center justify-center cursor-pointer disabled:opacity-60 relative ${
                    girlVoiceMode
                      ? "bg-gradient-to-br from-rose-500 to-fuchsia-500 hover:opacity-95"
                      : "bg-rose-500 hover:bg-rose-600"
                  }`}
                >
                  <FaMicrophone className="text-base" />
                  {girlVoiceMode && (
                    <span className="absolute -top-1 -right-1 text-[11px] leading-none">
                      👩
                    </span>
                  )}
                </button>
              )}
            </form>
          )}
        </div>
      )}
      <ImageLightbox
        isOpen={Boolean(lightboxPhoto)}
        src={lightboxPhoto?.src}
        title={lightboxPhoto?.title}
        subtitle={lightboxPhoto?.subtitle}
        onClose={() => setLightboxPhoto(null)}
      />
    </main>
  );
};

export default Message;
