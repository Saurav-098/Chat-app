import React, { useCallback, useEffect, useRef, useState } from "react";
import { useDispatch, useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import { FaBell, FaPhone, FaTimes, FaUserPlus, FaVideo } from "react-icons/fa";
import dp from "../assets/dp.png";
import { AUTH_TOKEN_KEY, serverUrl } from "../main";
import { setOtherUsers, setSelectedUser } from "../store/reducer/UserSlice";

const MUTE_KEY = "ps_notifications_muted";

function getNativeNotifBridge() {
  return typeof window !== "undefined" ? window.PrivateSpaceNotif : null;
}

export function isNotificationsMuted() {
  return localStorage.getItem(MUTE_KEY) === "true";
}

function playNotificationTone(kind = "message") {
  if (isNotificationsMuted()) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    if (kind === "call") {
      osc.type = "triangle";
      osc.frequency.setValueAtTime(587, ctx.currentTime);
      osc.frequency.setValueAtTime(784, ctx.currentTime + 0.12);
      gain.gain.setValueAtTime(0.08, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.35);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.35);
    } else {
      osc.type = "sine";
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.06, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.22);
    }

    osc.onended = () => ctx.close();
  } catch {
    // Autoplay blocked or unsupported
  }
}

function showBrowserNotification({
  messageId,
  title,
  body,
  icon,
  tag,
  senderId,
  isCall = false,
  onClick,
}) {
  if (isNotificationsMuted()) return;

  const nativeBridge = getNativeNotifBridge();
  if (nativeBridge?.showNotification) {
    try {
      nativeBridge.showNotification(
        String(messageId || `${Date.now()}`),
        title,
        body,
        String(senderId || ""),
        Boolean(isCall)
      );
      return;
    } catch {
      // Fall back to web Notification API
    }
  }

  if (typeof Notification === "undefined" || Notification.permission !== "granted") {
    return;
  }

  try {
    const notif = new Notification(title, {
      body,
      icon: icon || "/CHAT-APP.png",
      tag,
      silent: true, // We handle sound consistently via Web Audio
    });

    notif.onclick = () => {
      try {
        window.focus();
      } catch {
        // ignore
      }
      onClick?.();
      notif.close();
    };

    setTimeout(() => notif.close(), 5000);
  } catch {
    // Ignore if blocked in WebView
  }
}

const NotificationManager = () => {
  const { userData, socket, otherUsers, selectedUser } = useSelector(
    (state) => state.user
  );
  const currentUser = userData?.user || userData;
  const myId = currentUser?._id ? String(currentUser._id) : null;

  const dispatch = useDispatch();
  const navigate = useNavigate();

  const [toasts, setToasts] = useState([]);
  const [showPermissionPrompt, setShowPermissionPrompt] = useState(false);

  const selectedUserRef = useRef(selectedUser);
  const otherUsersRef = useRef(otherUsers);
  const myIdRef = useRef(myId);

  useEffect(() => {
    selectedUserRef.current = selectedUser;
  }, [selectedUser]);

  useEffect(() => {
    otherUsersRef.current = otherUsers;
  }, [otherUsers]);

  useEffect(() => {
    myIdRef.current = myId;
  }, [myId]);

  // Sync logged-in session to Android native background notification service
  useEffect(() => {
    const nativeBridge = getNativeNotifBridge();
    if (!nativeBridge || !myId) return;

    const token = localStorage.getItem(AUTH_TOKEN_KEY) || userData?.token || "";
    if (token) {
      try {
        nativeBridge.syncSession(serverUrl, token, myId);
        nativeBridge.setMuted(isNotificationsMuted());
      } catch {
        // Ignore bridge call failures safely
      }
    }
  }, [myId, userData]);

  // Ask once for browser or Android APK notifications if permission hasn't been decided yet
  useEffect(() => {
    if (!myId) return;
    const nativeBridge = getNativeNotifBridge();

    if (nativeBridge) {
      try {
        if (!nativeBridge.hasPermission()) {
          const timer = setTimeout(() => setShowPermissionPrompt(true), 1200);
          return () => clearTimeout(timer);
        }
      } catch {
        // ignore
      }
      return;
    }

    if (typeof Notification === "undefined") return;
    const promptedKey = `ps_notif_prompted_${myId}`;
    if (
      Notification.permission === "default" &&
      !localStorage.getItem(promptedKey)
    ) {
      const timer = setTimeout(() => setShowPermissionPrompt(true), 2200);
      return () => clearTimeout(timer);
    }
  }, [myId]);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (toast) => {
      if (isNotificationsMuted()) return;
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev.slice(-2), { ...toast, id }]);
      setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast]
  );

  const openFriendChat = useCallback(
    (friend) => {
      if (!friend?._id) return;
      dispatch(setSelectedUser(friend));
      if (otherUsersRef.current) {
        dispatch(
          setOtherUsers(
            otherUsersRef.current.map((u) =>
              String(u._id) === String(friend._id)
                ? { ...u, unreadCount: 0 }
                : u
            )
          )
        );
      }
      navigate("/");
    },
    [dispatch, navigate]
  );

  // Open the friend's chat directly when tapping a native Android top-bar notification
  useEffect(() => {
    const openBySenderId = (senderId) => {
      if (!senderId) return;
      const friend = (otherUsersRef.current || []).find(
        (u) => String(u._id) === String(senderId)
      );
      if (friend) {
        openFriendChat(friend);
      }
    };

    const nativeBridge = getNativeNotifBridge();
    if (nativeBridge?.consumePendingSender && otherUsers?.length) {
      try {
        const pendingId = nativeBridge.consumePendingSender();
        if (pendingId) openBySenderId(pendingId);
      } catch {
        // ignore
      }
    }

    const handleOpenChatEvent = (e) => {
      openBySenderId(e?.detail?.senderId);
    };
    window.addEventListener("ps-open-chat", handleOpenChatEvent);
    return () => window.removeEventListener("ps-open-chat", handleOpenChatEvent);
  }, [otherUsers, openFriendChat]);

  useEffect(() => {
    if (!socket) return;

    const handleNewMessage = (mess) => {
      const me = myIdRef.current;
      const senderId = String(mess.sender);
      const reciverId = String(mess.reciver);

      // Only notify receiver on incoming messages
      if (!me || reciverId !== me || senderId === me) return;

      const openChatId = selectedUserRef.current?._id
        ? String(selectedUserRef.current._id)
        : null;
      const isChatOpen = openChatId === senderId;

      const friend = (otherUsersRef.current || []).find(
        (u) => String(u._id) === senderId
      );
      const displayName =
        friend?.name || friend?.username || "New Private Message";
      const avatar = friend?.image || dp;

      // Respect "." privacy on notifications (never reveal text/photo before clicking ".")
      const bodyText =
        mess.isHiddenForReceiver || !mess.isRevealed
          ? "Sent you a private message (.) • Tap to open"
          : mess.message || "New message";

      if (!isChatOpen || document.hidden) {
        playNotificationTone("message");
      }

      if (!isChatOpen) {
        pushToast({
          type: "message",
          title: displayName,
          subtitle: friend?.username ? `@${friend.username}` : "",
          body: bodyText,
          avatar,
          onClick: () => friend && openFriendChat(friend),
        });
      }

      if (document.hidden || !isChatOpen) {
        showBrowserNotification({
          messageId: mess._id,
          senderId,
          title: `${displayName} • Private Space`,
          body: bodyText,
          icon: avatar,
          tag: `msg-${senderId}`,
          onClick: () => friend && openFriendChat(friend),
        });
      }
    };

    const handleFriendRequest = ({ username }) => {
      playNotificationTone("message");
      const title = "Friend Code Match Request";
      const body = `@${username || "Someone"} entered your friend code!`;
      pushToast({
        type: "friend",
        title,
        body,
      });
      if (document.hidden) {
        showBrowserNotification({
          title: `Private Space • ${title}`,
          body,
          tag: "friend-request",
        });
      }
    };

    const handleFriendConnected = (newFriend) => {
      playNotificationTone("message");
      const title = "New Friend Connected";
      const body = `You and @${newFriend?.username || "friend"} can now chat!`;
      pushToast({
        type: "friend",
        title,
        body,
        avatar: newFriend?.image || dp,
        onClick: () => newFriend?._id && openFriendChat(newFriend),
      });
      if (document.hidden) {
        showBrowserNotification({
          title: `Private Space • ${title}`,
          body,
          icon: newFriend?.image || dp,
          tag: "friend-connected",
          onClick: () => newFriend?._id && openFriendChat(newFriend),
        });
      }
    };

    const handleIncomingCall = ({ fromUser, callType }) => {
      playNotificationTone("call");
      const name = fromUser?.name || fromUser?.username || "Friend";
      const label = callType === "audio" ? "Audio Call" : "Video Call";
      if (document.hidden) {
        showBrowserNotification({
          messageId: `call-${fromUser?._id || Date.now()}`,
          senderId: fromUser?._id || "",
          isCall: true,
          title: `Incoming ${label}`,
          body: `${name} is calling you on Private Space`,
          icon: fromUser?.image || dp,
          tag: `call-${fromUser?._id || "incoming"}`,
        });
      }
    };

    socket.on("newMessage", handleNewMessage);
    socket.on("friendRequestReceived", handleFriendRequest);
    socket.on("friendConnected", handleFriendConnected);
    socket.on("call:incoming", handleIncomingCall);

    return () => {
      socket.off("newMessage", handleNewMessage);
      socket.off("friendRequestReceived", handleFriendRequest);
      socket.off("friendConnected", handleFriendConnected);
      socket.off("call:incoming", handleIncomingCall);
    };
  }, [socket, pushToast, openFriendChat]);

  const handleEnableBrowserNotifs = async () => {
    const promptedKey = myId ? `ps_notif_prompted_${myId}` : null;
    if (promptedKey) localStorage.setItem(promptedKey, "true");
    setShowPermissionPrompt(false);

    const nativeBridge = getNativeNotifBridge();
    if (nativeBridge?.requestPermission) {
      try {
        nativeBridge.requestPermission();
        return;
      } catch {
        // fall through
      }
    }

    try {
      await Notification.requestPermission();
    } catch {
      // ignore
    }
  };

  const handleDismissPrompt = () => {
    const promptedKey = myId ? `ps_notif_prompted_${myId}` : null;
    if (promptedKey) localStorage.setItem(promptedKey, "true");
    setShowPermissionPrompt(false);
  };

  return (
    <>
      {/* Subtle Top-Right Permission Prompt Banner */}
      {showPermissionPrompt && (
        <div className="fixed bottom-4 right-4 z-[70] max-w-xs bg-white border border-rose-200 rounded-2xl p-3.5 shadow-[0_12px_35px_rgba(244,63,94,0.2)] flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-500 flex items-center justify-center shrink-0">
            <FaBell className="text-sm" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-800">
              Turn on Message Alerts?
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              Get instant notifications when a friend sends a message or calls.
            </p>
            <div className="flex items-center gap-2 mt-2.5">
              <button
                type="button"
                onClick={handleEnableBrowserNotifs}
                className="px-3 py-1 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-[11px] font-semibold cursor-pointer transition"
              >
                Enable
              </button>
              <button
                type="button"
                onClick={handleDismissPrompt}
                className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-600 text-[11px] font-semibold cursor-pointer transition"
              >
                Later
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Live In-App Stacked Notification Toasts */}
      {toasts.length > 0 && (
        <div className="fixed top-4 right-4 z-[75] flex flex-col gap-2 w-[calc(100vw-32px)] max-w-sm pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              onClick={() => {
                dismissToast(t.id);
                t.onClick?.();
              }}
              className={`pointer-events-auto bg-white/95 backdrop-blur-md border border-rose-200 rounded-2xl p-3 shadow-[0_12px_32px_rgba(244,63,94,0.22)] flex items-center gap-3 transition-all hover:border-rose-400 ${
                t.onClick ? "cursor-pointer" : ""
              }`}
            >
              {t.avatar ? (
                <img
                  src={t.avatar}
                  alt={t.title}
                  className="w-11 h-11 rounded-full object-cover ring-2 ring-rose-200 shrink-0"
                />
              ) : (
                <div className="w-11 h-11 rounded-full bg-rose-100 text-rose-500 flex items-center justify-center shrink-0">
                  {t.type === "call" ? (
                    <FaVideo className="text-sm" />
                  ) : t.type === "audio" ? (
                    <FaPhone className="text-sm" />
                  ) : (
                    <FaUserPlus className="text-sm" />
                  )}
                </div>
              )}

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="text-xs sm:text-sm font-bold text-slate-800 truncate">
                    {t.title}
                  </p>
                  {t.subtitle && (
                    <span className="text-[10px] text-rose-400 font-medium truncate">
                      {t.subtitle}
                    </span>
                  )}
                </div>
                <p className="text-xs text-slate-500 truncate mt-0.5">
                  {t.body}
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  dismissToast(t.id);
                }}
                aria-label="Dismiss notification"
                className="shrink-0 w-7 h-7 rounded-full hover:bg-rose-50 text-slate-400 hover:text-rose-500 flex items-center justify-center transition cursor-pointer"
              >
                <FaTimes className="text-xs" />
              </button>
            </div>
          ))}
        </div>
      )}
    </>
  );
};

export default NotificationManager;
