import React, { useCallback, useEffect, useRef, useState } from "react";
import dp from "../assets/dp.png";
import { useDispatch, useSelector } from "react-redux";
import { AUTH_TOKEN_KEY, serverUrl } from "../main";
import axios from "axios";
import {
  setOtherUsers,
  setSearchData,
  setSelectedUser,
  setUserData,
} from "../store/reducer/UserSlice";
import { useNavigate } from "react-router-dom";
import { FaBell, FaBellSlash, FaLock, FaShieldAlt, FaUserPlus } from "react-icons/fa";
import FriendCodeModal from "./FriendCodeModal";
import ImageLightbox from "./ImageLightbox";

function formatShortTime(isoDate) {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const isToday = d.toDateString() === now.toDateString();
  if (isToday) {
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }
  return d.toLocaleDateString([], { day: "2-digit", month: "short" });
}

function getPreviewText(msg, meId) {
  if (!msg) return "";
  if (msg.isDeletedForEveryone) return "Message deleted";
  if (
    msg.isHiddenForReceiver ||
    (meId && String(msg.reciver) === String(meId) && !msg.isRevealed)
  ) {
    return ".";
  }
  if (msg.messageType === "call") return msg.message || "Call";
  if (msg.messageType === "audio" || msg.audio) return "Voice note";
  if (msg.message) return msg.message;
  if (msg.image) return "Photo";
  return "";
}

const Sidebar = () => {
  const { userData, otherUsers, selectedUser, onlineUsers, searchData, socket } =
    useSelector((state) => state.user);

  const user = userData?.user || userData;
  const myId = user?._id ? String(user._id) : null;

  const [input, setInput] = useState("");
  const [showFriendModal, setShowFriendModal] = useState(false);
  const [friendStatus, setFriendStatus] = useState(null);
  const [typingUsers, setTypingUsers] = useState({});
  const [previewPhoto, setPreviewPhoto] = useState(null);
  const [isMuted, setIsMuted] = useState(
    () => localStorage.getItem("ps_notifications_muted") === "true"
  );

  const handleToggleNotifications = async () => {
    const nextMuted = !isMuted;
    localStorage.setItem("ps_notifications_muted", String(nextMuted));
    setIsMuted(nextMuted);

    try {
      window.PrivateSpaceNotif?.setMuted?.(nextMuted);
    } catch {
      // ignore
    }

    if (
      !nextMuted &&
      typeof Notification !== "undefined" &&
      Notification.permission === "default"
    ) {
      try {
        await Notification.requestPermission();
      } catch {
        // ignore
      }
    }
  };

  const dispatch = useDispatch();
  const navigate = useNavigate();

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

  const fetchFriends = useCallback(async () => {
    try {
      const result = await axios.get(`${serverUrl}/api/user/others`, {
        withCredentials: true,
      });
      dispatch(setOtherUsers(result.data));
    } catch (error) {
      console.log(error);
    }
  }, [dispatch]);

  const fetchFriendStatus = useCallback(async () => {
    try {
      const result = await axios.get(`${serverUrl}/api/user/friends/status`, {
        withCredentials: true,
      });
      setFriendStatus(result.data);
    } catch (error) {
      console.log(error);
    }
  }, []);

  useEffect(() => {
    if (userData) {
      fetchFriendStatus();
    }
  }, [userData, fetchFriendStatus]);

  // Update browser tab title with total unread count
  useEffect(() => {
    const totalUnread = (otherUsers || []).reduce(
      (sum, f) => sum + (f.unreadCount || 0),
      0
    );
    document.title =
      totalUnread > 0 ? `(${totalUnread}) Private Space` : "Private Space";
  }, [otherUsers]);

  useEffect(() => {
    if (!socket) return;

    const handleFriendConnected = (newFriend) => {
      fetchFriends();
      fetchFriendStatus();
      if (newFriend?._id) {
        setInput("");
        dispatch(setSearchData([]));
      }
    };

    const handleFriendRequestReceived = () => {
      fetchFriendStatus();
    };

    const handleFriendRemoved = ({ friendId }) => {
      fetchFriends();
      if (selectedUserRef.current?._id === friendId) {
        dispatch(setSelectedUser(null));
      }
    };

    // Global live update for unread badges, previews & sorting
    const handleGlobalNewMessage = (mess) => {
      const me = myIdRef.current;
      const list = otherUsersRef.current || [];
      const senderId = String(mess.sender);
      const reciverId = String(mess.reciver);

      const isIncoming = me && reciverId === me && senderId !== me;
      const friendId = isIncoming ? senderId : reciverId;
      const openChatId = selectedUserRef.current?._id
        ? String(selectedUserRef.current._id)
        : null;
      const isChatOpen = openChatId === friendId;

      const exists = list.some((u) => String(u._id) === friendId);
      if (!exists) {
        fetchFriends();
        return;
      }

      const preview = getPreviewText(mess, me);
      const timestamp = mess.createdAt || new Date().toISOString();

      const updated = list.map((u) => {
        if (String(u._id) !== friendId) return u;
        return {
          ...u,
          lastMessage: preview,
          lastMessageAt: timestamp,
          unreadCount:
            isIncoming && !isChatOpen ? (u.unreadCount || 0) + 1 : 0,
        };
      });

      updated.sort((a, b) => {
        const tA = a.lastMessageAt ? new Date(a.lastMessageAt).getTime() : 0;
        const tB = b.lastMessageAt ? new Date(b.lastMessageAt).getTime() : 0;
        return tB - tA;
      });

      dispatch(setOtherUsers(updated));
    };

    const handleAllMessagesCleared = () => {
      const list = otherUsersRef.current || [];
      dispatch(
        setOtherUsers(
          list.map((u) => ({
            ...u,
            lastMessage: "",
            lastMessageAt: null,
            unreadCount: 0,
          }))
        )
      );
    };

    const handleDeletedForEveryone = () => {
      fetchFriends();
    };

    const handleMessageExpired = () => {
      fetchFriends();
    };

    const handleTypingStart = ({ from }) => {
      if (!from) return;
      setTypingUsers((prev) => ({ ...prev, [String(from)]: true }));
    };

    const handleTypingStop = ({ from }) => {
      if (!from) return;
      setTypingUsers((prev) => {
        const next = { ...prev };
        delete next[String(from)];
        return next;
      });
    };

    socket.on("friendConnected", handleFriendConnected);
    socket.on("friendRequestReceived", handleFriendRequestReceived);
    socket.on("friendRemoved", handleFriendRemoved);
    socket.on("newMessage", handleGlobalNewMessage);
    socket.on("allMessagesCleared", handleAllMessagesCleared);
    socket.on("messageDeletedForEveryone", handleDeletedForEveryone);
    socket.on("messageExpired", handleMessageExpired);
    socket.on("typing:start", handleTypingStart);
    socket.on("typing:stop", handleTypingStop);

    return () => {
      socket.off("friendConnected", handleFriendConnected);
      socket.off("friendRequestReceived", handleFriendRequestReceived);
      socket.off("friendRemoved", handleFriendRemoved);
      socket.off("newMessage", handleGlobalNewMessage);
      socket.off("allMessagesCleared", handleAllMessagesCleared);
      socket.off("messageDeletedForEveryone", handleDeletedForEveryone);
      socket.off("messageExpired", handleMessageExpired);
      socket.off("typing:start", handleTypingStart);
      socket.off("typing:stop", handleTypingStop);
    };
  }, [socket, dispatch, fetchFriends, fetchFriendStatus]);

  const handleSelectFriend = (friend) => {
    dispatch(setSelectedUser(friend));
    if (friend.unreadCount > 0 && otherUsers) {
      dispatch(
        setOtherUsers(
          otherUsers.map((u) =>
            u._id === friend._id ? { ...u, unreadCount: 0 } : u
          )
        )
      );
    }
  };

  const handleLogOut = async () => {
    try {
      await axios.get(`${serverUrl}/api/auth/logout`, {
        withCredentials: true,
      });
    } catch (error) {
      console.log(error);
    } finally {
      try {
        window.PrivateSpaceNotif?.clearSession?.();
      } catch {
        // ignore
      }
      localStorage.removeItem(AUTH_TOKEN_KEY);
      document.title = "Private Space";
      dispatch(setUserData(null));
      dispatch(setOtherUsers(null));
      dispatch(setSelectedUser(null));
      navigate("/login");
    }
  };

  useEffect(() => {
    if (!input.trim()) {
      dispatch(setSearchData([]));
      return;
    }

    const timer = setTimeout(async () => {
      try {
        const result = await axios.get(
          `${serverUrl}/api/user/search?query=${encodeURIComponent(
            input.trim()
          )}`,
          { withCredentials: true }
        );
        dispatch(setSearchData(result.data));
      } catch (error) {
        console.log(error);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [input, dispatch]);

  const usersToShow = input.trim() ? searchData : otherUsers;
  const incomingCount = friendStatus?.receivedRequests?.length || 0;

  return (
    <>
      <aside
        className={`w-full sm:w-80 md:w-96 h-full bg-rose-50 flex flex-col ${
          selectedUser ? "hidden lg:flex" : "flex"
        }`}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-5 pt-7 pb-8 rounded-b-[55px] shadow-[0_8px_25px_rgba(244,63,94,0.18)]">
          <div className="flex items-center justify-between">
            <h1 className="text-white text-2xl font-bold tracking-wide">
              Private Space <span className="text-white/80 text-lg">♡</span>
            </h1>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleToggleNotifications}
                title={
                  isMuted
                    ? "Notifications muted (click to unmute)"
                    : "Notifications ON (click to mute)"
                }
                className={`flex items-center justify-center w-8 h-8 rounded-full transition cursor-pointer ${
                  isMuted
                    ? "bg-white/10 text-white/60 hover:bg-white/20"
                    : "bg-white/20 text-white hover:bg-white/30"
                }`}
              >
                {isMuted ? (
                  <FaBellSlash className="text-xs" />
                ) : (
                  <FaBell className="text-xs" />
                )}
              </button>

              {user?.role === "admin" && (
                <button
                  type="button"
                  onClick={() => navigate("/admin")}
                  title="Admin Panel"
                  className="flex items-center justify-center bg-amber-300/90 hover:bg-amber-300 text-rose-700 w-8 h-8 rounded-full transition cursor-pointer shadow-sm"
                >
                  <FaShieldAlt className="text-sm" />
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  fetchFriendStatus();
                  setShowFriendModal(true);
                }}
                title="Add friend by code"
                className="relative flex items-center gap-1.5 bg-white/20 hover:bg-white/30 text-white text-xs font-semibold px-3 py-2 rounded-full transition cursor-pointer"
              >
                <FaUserPlus className="text-sm" />
                <span>Add</span>
                {incomingCount > 0 && (
                  <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-300 text-rose-700 text-[10px] font-bold flex items-center justify-center">
                    {incomingCount}
                  </span>
                )}
              </button>
            </div>
          </div>

          <div className="mt-6 flex items-center justify-between">
            <div className="min-w-0">
              <p className="text-rose-100 text-sm font-medium">Hii,</p>

              <h2 className="text-white text-xl font-bold mt-1 truncate max-w-[190px]">
                {user?.name || user?.username || "User"}
              </h2>

              <p className="text-white/80 text-xs mt-1 font-mono">
                Code: {friendStatus?.friendCode || user?.friendCode || "..."}
              </p>
            </div>

            <div className="relative shrink-0">
              <img
                src={user?.image || dp}
                alt="profile"
                className="w-14 h-14 rounded-full object-cover border-4 border-white/80 shadow-lg cursor-pointer"
                onClick={() => navigate("/profile")}
              />

              <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-400 rounded-full border-[3px] border-white" />
            </div>
          </div>
        </div>

        {/* Search */}
        <div className="px-4 pt-5 pb-3">
          <div className="relative">
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-lg">
              ⌕
            </span>

            <input
              type="text"
              placeholder="Search usernames..."
              value={input}
              onChange={(e) => setInput(e.target.value)}
              className="w-full bg-white border border-rose-100 rounded-2xl pl-11 pr-4 py-3 text-sm text-slate-700 outline-none shadow-sm placeholder:text-slate-400 focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
            />
          </div>
        </div>

        {/* Section Header */}
        <div className="px-5 pt-2 pb-2 flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-slate-400">
            {input.trim() ? "Search Results" : "Friends"}
          </h3>

          <span className="text-xs text-rose-400 font-medium">
            {usersToShow?.length || 0}
          </span>
        </div>

        {/* User List */}
        <div className="flex-1 overflow-y-auto px-2 sm:px-3 py-1">
          {usersToShow?.length > 0 ? (
            usersToShow.map((item) => {
              const isFriend = item.isFriend !== false;
              const isSelected = isFriend && selectedUser?._id === item._id;
              const isOnline = isFriend && onlineUsers?.includes(item._id);
              const unread = isFriend ? item.unreadCount || 0 : 0;

              if (!isFriend) {
                return (
                  <div
                    key={item._id}
                    onClick={() => {
                      fetchFriendStatus();
                      setShowFriendModal(true);
                    }}
                    className="group relative flex items-center gap-3 px-3 py-3.5 mb-1.5 rounded-2xl cursor-pointer bg-white/50 hover:bg-white border border-dashed border-rose-200 transition-all duration-200"
                  >
                    <div className="relative shrink-0 w-12 h-12 sm:w-14 sm:h-14 rounded-full bg-rose-100/70 flex items-center justify-center text-rose-400">
                      <FaLock className="text-lg" />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h2 className="text-[14px] sm:text-[15px] font-semibold text-slate-700 truncate">
                        @{item.username}
                      </h2>

                      <p className="text-[11px] text-slate-400 mt-0.5 truncate">
                        {item.hasPendingFromThem
                          ? "Entered your code — enter theirs!"
                          : item.hasPendingFromMe
                          ? "Waiting for code match..."
                          : "Exchange codes to unlock chat"}
                      </p>
                    </div>

                    <span
                      className={`shrink-0 text-[10px] font-semibold px-2.5 py-1 rounded-full ${
                        item.hasPendingFromThem
                          ? "bg-amber-100 text-amber-700"
                          : item.hasPendingFromMe
                          ? "bg-rose-100 text-rose-500"
                          : "bg-slate-100 text-slate-500"
                      }`}
                    >
                      {item.hasPendingFromThem
                        ? "Match"
                        : item.hasPendingFromMe
                        ? "Pending"
                        : "Locked"}
                    </span>
                  </div>
                );
              }

              return (
                <div
                  key={item._id}
                  onClick={() => handleSelectFriend(item)}
                  className={`group relative flex items-center gap-3 px-3 py-3.5 mb-1.5 rounded-2xl cursor-pointer transition-all duration-200 ${
                    isSelected
                      ? "bg-white shadow-[0_4px_18px_rgba(244,63,94,0.12)]"
                      : "hover:bg-white/80 hover:shadow-sm"
                  }`}
                >
                  {isSelected && (
                    <span className="absolute left-0 top-3 bottom-3 w-1 rounded-r-full bg-rose-500" />
                  )}

                  <div
                    className="relative shrink-0"
                    onClick={(e) => {
                      e.stopPropagation();
                      setPreviewPhoto({
                        src: item.image || dp,
                        title: item.name || item.username,
                        subtitle: `@${item.username}`,
                      });
                    }}
                    title="View profile photo"
                  >
                    <img
                      src={item.image || dp}
                      alt={item.username}
                      loading="lazy"
                      decoding="async"
                      className={`w-12 h-12 sm:w-14 sm:h-14 rounded-full object-cover transition-all duration-200 hover:scale-105 ${
                        isSelected
                          ? "ring-2 ring-rose-300 ring-offset-2 ring-offset-white"
                          : "ring-2 ring-white group-hover:ring-rose-100"
                      }`}
                    />

                    {isOnline && (
                      <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-400 rounded-full border-[3px] border-white shadow-sm" />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <h2 className="text-[14px] sm:text-[15px] font-semibold text-slate-800 truncate">
                        {item.name || item.username}
                      </h2>

                      {item.lastMessageAt ? (
                        <span
                          className={`shrink-0 text-[10px] font-medium ${
                            unread > 0 ? "text-rose-500" : "text-slate-400"
                          }`}
                        >
                          {formatShortTime(item.lastMessageAt)}
                        </span>
                      ) : (
                        isOnline && (
                          <span className="hidden sm:block shrink-0 text-[10px] font-semibold text-emerald-500">
                            online
                          </span>
                        )
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-2 mt-1">
                      {typingUsers[String(item._id)] ? (
                        <p className="text-xs sm:text-[13px] font-semibold text-rose-500 animate-pulse truncate">
                          typing...
                        </p>
                      ) : (
                        <p
                          className={`text-xs sm:text-[13px] truncate ${
                            unread > 0
                              ? "text-slate-700 font-semibold"
                              : "text-slate-400"
                          }`}
                        >
                          {item.lastMessage ||
                            (isOnline ? "Active now" : `@${item.username}`)}
                        </p>
                      )}

                      {unread > 0 && (
                        <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-sm">
                          {unread > 99 ? "99+" : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          ) : (
            <div className="flex flex-col items-center justify-center py-14 px-5 text-center">
              <div className="w-16 h-16 rounded-2xl bg-white flex items-center justify-center shadow-sm mb-4">
                <span className="text-3xl">
                  {input.trim() ? "🔍" : "🔒"}
                </span>
              </div>

              <h3 className="text-sm font-semibold text-slate-700">
                {input.trim() ? "No user found" : "No friends connected yet"}
              </h3>

              <p className="text-xs text-slate-400 mt-1 max-w-[220px]">
                {input.trim()
                  ? "Try searching with another username"
                  : "Exchange secret friend codes to unlock private chat"}
              </p>

              {!input.trim() && (
                <button
                  type="button"
                  onClick={() => {
                    fetchFriendStatus();
                    setShowFriendModal(true);
                  }}
                  className="mt-4 px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer"
                >
                  <FaUserPlus />
                  Add Friend by Code
                </button>
              )}
            </div>
          )}
        </div>

        {/* Logout */}
        <div className="p-4 bg-rose-50 border-t border-rose-100">
          <button
            className="w-full py-3 rounded-2xl bg-white border border-rose-200 hover:bg-rose-500 hover:border-rose-500 hover:text-white text-rose-500 font-semibold active:scale-[0.98] transition-all duration-200 shadow-sm cursor-pointer"
            onClick={handleLogOut}
          >
            Logout
          </button>
        </div>
      </aside>

      <FriendCodeModal
        isOpen={showFriendModal}
        onClose={() => setShowFriendModal(false)}
        friendStatus={friendStatus}
        onRefreshStatus={fetchFriendStatus}
        onFriendConnected={() => {
          fetchFriends();
          setInput("");
          dispatch(setSearchData([]));
        }}
      />

      <ImageLightbox
        isOpen={Boolean(previewPhoto)}
        src={previewPhoto?.src}
        title={previewPhoto?.title}
        subtitle={previewPhoto?.subtitle}
        onClose={() => setPreviewPhoto(null)}
      />
    </>
  );
};

export default Sidebar;
