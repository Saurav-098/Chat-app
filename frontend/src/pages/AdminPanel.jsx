import React, { useCallback, useEffect, useState } from "react";
import { useSelector } from "react-redux";
import { useNavigate } from "react-router-dom";
import axios from "axios";
import { IoIosArrowRoundBack } from "react-icons/io";
import {
  FaBan,
  FaComments,
  FaCrosshairs,
  FaExternalLinkAlt,
  FaMapMarkerAlt,
  FaSearch,
  FaShieldAlt,
  FaSyncAlt,
  FaTrash,
  FaUsers,
} from "react-icons/fa";
import dp from "../assets/dp.png";
import { serverUrl } from "../main";
import VoiceNotePlayer from "../components/VoiceNotePlayer";
import AdminLiveMap from "../components/AdminLiveMap";

function formatDateTime(isoDate) {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleString([], {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const TYPE_FILTERS = [
  { id: "all", label: "All" },
  { id: "text", label: "Text" },
  { id: "image", label: "Photos" },
  { id: "audio", label: "Voice Notes" },
  { id: "call", label: "Calls" },
];

const AdminPanel = () => {
  const { userData, socket } = useSelector((state) => state.user);
  const currentUser = userData?.user || userData;
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState("users"); // "users" | "messages" | "locations"
  const [stats, setStats] = useState(null);
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState("");

  // Selected User Inspector state
  const [selectedUserInfo, setSelectedUserInfo] = useState(null);
  const [userConversations, setUserConversations] = useState([]);
  const [selectedPartner, setSelectedPartner] = useState(null);
  const [threadMessages, setThreadMessages] = useState([]);
  const [loadingUserView, setLoadingUserView] = useState(false);
  const [loadingThread, setLoadingThread] = useState(false);

  // All Messages tab state
  const [messages, setMessages] = useState([]);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [deletedOnly, setDeletedOnly] = useState(false);

  // Live Map tab state
  const [locations, setLocations] = useState([]);
  const [focusedUserId, setFocusedUserId] = useState(null);

  const [loading, setLoading] = useState(false);
  const [deletingId, setDeletingId] = useState(null);
  const [deletingAll, setDeletingAll] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState("");

  const fetchLocations = useCallback(async () => {
    try {
      const res = await axios.get(`${serverUrl}/api/admin/locations`, {
        withCredentials: true,
      });
      setLocations(res.data || []);
    } catch (error) {
      setErr(
        error?.response?.data?.message || "Could not load live locations."
      );
    }
  }, []);

  const fetchUsers = useCallback(async () => {
    try {
      const res = await axios.get(`${serverUrl}/api/admin/users`, {
        params: { search: userSearch.trim() },
        withCredentials: true,
      });
      setUsers(res.data || []);
    } catch (error) {
      setErr(error?.response?.data?.message || "Could not load users.");
    }
  }, [userSearch]);

  const fetchAdminData = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const [statsRes, usersRes, msgsRes, locRes] = await Promise.all([
        axios.get(`${serverUrl}/api/admin/stats`, { withCredentials: true }),
        axios.get(`${serverUrl}/api/admin/users`, {
          params: { search: userSearch.trim() },
          withCredentials: true,
        }),
        axios.get(`${serverUrl}/api/admin/messages`, {
          params: {
            search: search.trim(),
            type: typeFilter,
            deletedOnly: deletedOnly ? "true" : "false",
            limit: 150,
          },
          withCredentials: true,
        }),
        axios.get(`${serverUrl}/api/admin/locations`, { withCredentials: true }),
      ]);
      setStats(statsRes.data);
      setUsers(usersRes.data || []);
      setMessages(msgsRes.data || []);
      setLocations(locRes.data || []);
    } catch (error) {
      setErr(
        error?.response?.data?.message || "Could not load admin dashboard."
      );
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, deletedOnly, userSearch]);

  const openUserInspector = useCallback(async (userId) => {
    setActiveTab("users");
    setLoadingUserView(true);
    setErr("");
    setSelectedPartner(null);
    setThreadMessages([]);
    try {
      const res = await axios.get(
        `${serverUrl}/api/admin/users/${userId}/conversations`,
        { withCredentials: true }
      );
      setSelectedUserInfo(res.data.user);
      const convs = res.data.conversations || [];
      setUserConversations(convs);

      // Automatically open their most recent conversation if one exists
      if (convs.length > 0) {
        const firstPartner = convs[0].partner;
        setSelectedPartner(firstPartner);
        setLoadingThread(true);
        try {
          const threadRes = await axios.get(
            `${serverUrl}/api/admin/users/${userId}/messages/${firstPartner._id}`,
            { withCredentials: true }
          );
          setThreadMessages(threadRes.data || []);
        } finally {
          setLoadingThread(false);
        }
      }
    } catch (error) {
      setErr(error?.response?.data?.message || "Could not load user details.");
    } finally {
      setLoadingUserView(false);
    }
  }, []);

  const openPartnerThread = async (partner) => {
    if (!selectedUserInfo?._id) return;
    setSelectedPartner(partner);
    setLoadingThread(true);
    setErr("");
    try {
      const res = await axios.get(
        `${serverUrl}/api/admin/users/${selectedUserInfo._id}/messages/${partner._id}`,
        { withCredentials: true }
      );
      setThreadMessages(res.data || []);
    } catch (error) {
      setErr(error?.response?.data?.message || "Could not load conversation.");
    } finally {
      setLoadingThread(false);
    }
  };

  useEffect(() => {
    if (currentUser?.role !== "admin") {
      navigate("/");
      return;
    }
    const timer = setTimeout(fetchAdminData, 200);
    return () => clearTimeout(timer);
  }, [currentUser, navigate, fetchAdminData]);

  // Live location updates via Socket.IO
  useEffect(() => {
    if (!socket || currentUser?.role !== "admin") return;
    const handleLocationUpdate = async () => {
      await fetchLocations();
      await fetchUsers();
      if (selectedUserInfo?._id) {
        try {
          const res = await axios.get(
            `${serverUrl}/api/admin/users/${selectedUserInfo._id}/conversations`,
            { withCredentials: true }
          );
          setSelectedUserInfo(res.data.user);
        } catch {
          // ignore transient refresh error
        }
      }
    };
    socket.on("admin:locationUpdated", handleLocationUpdate);
    return () => {
      socket.off("admin:locationUpdated", handleLocationUpdate);
    };
  }, [socket, currentUser, fetchLocations, fetchUsers, selectedUserInfo?._id]);

  const handleDeleteOne = async (messageId) => {
    if (
      !window.confirm(
        "Permanently delete this message from the MongoDB database? This cannot be undone."
      )
    ) {
      return;
    }

    setErr("");
    setMsg("");
    setDeletingId(messageId);
    try {
      const res = await axios.delete(
        `${serverUrl}/api/admin/messages/${messageId}`,
        { withCredentials: true }
      );
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
      setThreadMessages((prev) => prev.filter((m) => m._id !== messageId));
      setMsg(res.data.message || "Message permanently deleted");
      setStats((prev) =>
        prev
          ? { ...prev, totalMessages: Math.max(0, prev.totalMessages - 1) }
          : prev
      );
    } catch (error) {
      setErr(error?.response?.data?.message || "Failed to delete message");
    } finally {
      setDeletingId(null);
    }
  };

  const handleDeleteAll = async () => {
    const typed = window.prompt(
      'Type "DELETE_ALL" to permanently delete ALL messages, photos, and voice notes from the database:'
    );
    if (typed !== "DELETE_ALL") return;

    setErr("");
    setMsg("");
    setDeletingAll(true);
    try {
      const res = await axios.delete(`${serverUrl}/api/admin/messages`, {
        data: { confirm: "DELETE_ALL" },
        withCredentials: true,
      });
      setMessages([]);
      setThreadMessages([]);
      setUserConversations([]);
      setMsg(res.data.message || "All messages deleted");
      await fetchAdminData();
    } catch (error) {
      setErr(error?.response?.data?.message || "Failed to delete all messages");
    } finally {
      setDeletingAll(false);
    }
  };

  const selectedUserIsSharing = Boolean(
    selectedUserInfo?.locationSharing?.enabled &&
      typeof selectedUserInfo.locationSharing.lat === "number" &&
      typeof selectedUserInfo.locationSharing.lng === "number"
  );

  return (
    <div className="min-h-screen bg-gradient-to-br from-rose-50 via-pink-50 to-slate-50 px-3 sm:px-6 py-5">
      <div className="max-w-6xl mx-auto">
        {/* Header Card */}
        <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 rounded-[28px] px-5 sm:px-7 py-6 text-white shadow-[0_12px_35px_rgba(244,63,94,0.2)] flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate("/")}
              aria-label="Back to chats"
              className="w-10 h-10 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center transition cursor-pointer"
            >
              <IoIosArrowRoundBack className="text-3xl" />
            </button>

            <div>
              <div className="flex items-center gap-2">
                <FaShieldAlt className="text-amber-200" />
                <h1 className="text-xl sm:text-2xl font-bold">
                  Admin Panel — Private Space
                </h1>
              </div>
              <p className="text-rose-100 text-xs sm:text-sm mt-0.5">
                Click any user to inspect their conversations &amp; live map
                location
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleDeleteAll}
            disabled={deletingAll || (stats?.totalMessages || 0) === 0}
            className="px-4 py-2.5 rounded-2xl bg-red-600 hover:bg-red-700 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 shadow-md active:scale-95 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <FaTrash className="text-xs" />
            {deletingAll ? "Deleting..." : "Delete All Messages"}
          </button>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 mt-5">
          {[
            { label: "Users", value: stats?.totalUsers ?? "-" },
            { label: "Messages", value: stats?.totalMessages ?? "-" },
            { label: "Photos", value: stats?.photoMessages ?? "-" },
            { label: "Voice Notes", value: stats?.voiceMessages ?? "-" },
            {
              label: "Soft-Deleted",
              value: stats?.softDeletedMessages ?? "-",
              highlight: true,
            },
            {
              label: "Live Map",
              value: locations.length,
              emerald: true,
            },
          ].map((stat) => (
            <div
              key={stat.label}
              className="bg-white rounded-2xl border border-rose-100 p-3.5 shadow-sm"
            >
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                {stat.label}
              </p>
              <p
                className={`text-2xl font-bold mt-1 ${
                  stat.highlight
                    ? "text-rose-500"
                    : stat.emerald
                    ? "text-emerald-600"
                    : "text-slate-800"
                }`}
              >
                {stat.value}
              </p>
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="mt-5 flex flex-wrap items-center gap-2 bg-white border border-rose-100 p-1.5 rounded-2xl shadow-sm w-fit">
          <button
            type="button"
            onClick={() => setActiveTab("users")}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "users"
                ? "bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-sm"
                : "text-slate-500 hover:text-rose-500"
            }`}
          >
            <FaUsers className="text-xs" />
            Users ({users.length})
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("messages")}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition cursor-pointer ${
              activeTab === "messages"
                ? "bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-sm"
                : "text-slate-500 hover:text-rose-500"
            }`}
          >
            Messages &amp; Media
          </button>

          <button
            type="button"
            onClick={() => {
              setActiveTab("locations");
              fetchLocations();
            }}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              activeTab === "locations"
                ? "bg-gradient-to-r from-rose-500 to-pink-500 text-white shadow-sm"
                : "text-slate-500 hover:text-rose-500"
            }`}
          >
            <FaMapMarkerAlt className="text-xs" />
            Live Map ({locations.length})
          </button>
        </div>

        {/* Notices */}
        {err && (
          <p className="mt-4 bg-rose-50 border border-rose-200 text-rose-600 text-sm rounded-2xl px-4 py-3">
            {err}
          </p>
        )}
        {msg && (
          <p className="mt-4 bg-emerald-50 border border-emerald-200 text-emerald-700 text-sm rounded-2xl px-4 py-3">
            {msg}
          </p>
        )}

        {/* ===== TAB 1: USERS EXPLORER ===== */}
        {activeTab === "users" && (
          <div className="mt-5">
            {selectedUserInfo ? (
              /* User Inspector: Chats + Live Location */
              <div className="space-y-4">
                <div className="bg-white rounded-3xl border border-rose-100 p-4 sm:p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedUserInfo(null);
                        setSelectedPartner(null);
                        setThreadMessages([]);
                      }}
                      className="w-9 h-9 rounded-full bg-rose-50 hover:bg-rose-100 text-rose-500 flex items-center justify-center transition cursor-pointer"
                      title="Back to all users"
                    >
                      <IoIosArrowRoundBack className="text-2xl" />
                    </button>

                    <div className="relative shrink-0">
                      <img
                        src={selectedUserInfo.image || dp}
                        alt={selectedUserInfo.username}
                        className="w-14 h-14 rounded-full object-cover ring-2 ring-rose-200"
                      />
                      {selectedUserInfo.isOnline && (
                        <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white" />
                      )}
                    </div>

                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h2 className="text-lg font-bold text-slate-800 truncate">
                          {selectedUserInfo.name || selectedUserInfo.username}
                        </h2>
                        <span className="text-xs px-2 py-0.5 rounded-full bg-rose-50 text-rose-500 font-semibold">
                          @{selectedUserInfo.username}
                        </span>
                        {selectedUserInfo.isOnline && (
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-600 font-semibold">
                            Online
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 truncate mt-0.5">
                        {selectedUserInfo.email} •{" "}
                        {selectedUserInfo.friendsCount} friends
                      </p>
                    </div>
                  </div>

                  {selectedUserIsSharing && (
                    <a
                      href={`https://www.google.com/maps?q=${selectedUserInfo.locationSharing.lat},${selectedUserInfo.locationSharing.lng}`}
                      target="_blank"
                      rel="noreferrer"
                      className="px-4 py-2 rounded-xl bg-emerald-50 hover:bg-emerald-500 text-emerald-600 hover:text-white border border-emerald-200 text-xs font-semibold flex items-center gap-1.5 transition"
                    >
                      <FaExternalLinkAlt className="text-[10px]" />
                      Open in Google Maps
                    </a>
                  )}
                </div>

                {/* User's Live Location Card / Embedded Map */}
                <div className="bg-white rounded-3xl border border-rose-100 p-4 shadow-sm">
                  <div className="flex items-center justify-between mb-3">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                      <FaMapMarkerAlt className="text-rose-500" />
                      Live Location of @{selectedUserInfo.username}
                    </h3>
                    {selectedUserIsSharing ? (
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-600">
                        {selectedUserInfo.locationSharing.mode === "background"
                          ? "APK • Always"
                          : "Web • Open"}{" "}
                        • Updated{" "}
                        {formatDateTime(
                          selectedUserInfo.locationSharing.updatedAt
                        )}
                      </span>
                    ) : (
                      <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-slate-100 text-slate-500">
                        Not sharing location
                      </span>
                    )}
                  </div>

                  {selectedUserIsSharing ? (
                    <AdminLiveMap
                      locations={[selectedUserInfo]}
                      focusedUserId={selectedUserInfo._id}
                      heightClass="h-[260px] sm:h-[300px]"
                    />
                  ) : (
                    <div className="bg-rose-50/60 border border-dashed border-rose-200 rounded-2xl py-8 text-center">
                      <p className="text-xs font-semibold text-slate-600">
                        @{selectedUserInfo.username} is not currently sharing
                        their live location.
                      </p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Once they tap &quot;Allow Sharing&quot; in the consent
                        popup, their live pin will appear right here.
                      </p>
                    </div>
                  )}
                </div>

                {/* Two-column Chat Explorer */}
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                  {/* Left: Who this user talked to */}
                  <div className="lg:col-span-4 bg-white rounded-3xl border border-rose-100 p-4 shadow-sm max-h-[540px] flex flex-col">
                    <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2 mb-3">
                      <FaComments className="text-rose-500" />
                      Conversations ({userConversations.length})
                    </h3>

                    <div className="flex-1 overflow-y-auto space-y-2">
                      {loadingUserView ? (
                        <p className="text-xs text-slate-400 py-8 text-center">
                          Loading conversations...
                        </p>
                      ) : userConversations.length > 0 ? (
                        userConversations.map((conv) => {
                          const isActive =
                            selectedPartner?._id === conv.partner._id;
                          return (
                            <div
                              key={conv.partner._id}
                              onClick={() => openPartnerThread(conv.partner)}
                              className={`flex items-center gap-3 p-3 rounded-2xl border cursor-pointer transition ${
                                isActive
                                  ? "bg-rose-50 border-rose-300 shadow-sm"
                                  : "bg-slate-50/60 border-transparent hover:bg-rose-50/50"
                              }`}
                            >
                              <img
                                src={conv.partner.image || dp}
                                alt={conv.partner.username}
                                className="w-10 h-10 rounded-full object-cover shrink-0 ring-2 ring-white"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-1">
                                  <p className="text-xs font-bold text-slate-800 truncate">
                                    @{conv.partner.username}
                                  </p>
                                  <span className="text-[10px] font-semibold text-rose-500 shrink-0">
                                    {conv.messageCount}
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 truncate">
                                  {conv.lastMessage || "No preview"}
                                </p>
                                {conv.deletedCount > 0 && (
                                  <span className="inline-block mt-1 text-[9px] font-semibold px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-600">
                                    {conv.deletedCount} soft-deleted
                                  </span>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-400 py-10 text-center">
                          This user has not chatted with anyone yet.
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Right: Full chat thread */}
                  <div className="lg:col-span-8 bg-white rounded-3xl border border-rose-100 p-4 shadow-sm max-h-[540px] flex flex-col">
                    <div className="flex items-center justify-between pb-3 mb-3 border-b border-rose-100">
                      <h3 className="text-sm font-bold text-slate-800 truncate">
                        {selectedPartner ? (
                          <>
                            Chat: @{selectedUserInfo.username}{" "}
                            <span className="text-rose-400">↔</span> @
                            {selectedPartner.username}
                          </>
                        ) : (
                          "Select a conversation"
                        )}
                      </h3>
                      <span className="text-[11px] text-slate-400 shrink-0">
                        {threadMessages.length} messages
                      </span>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2.5 pr-1">
                      {loadingThread ? (
                        <p className="text-xs text-slate-400 py-10 text-center">
                          Loading messages...
                        </p>
                      ) : threadMessages.length > 0 ? (
                        threadMessages.map((item) => {
                          const fromSelected =
                            String(item.sender?._id || item.sender) ===
                            String(selectedUserInfo._id);
                          const deletedForCount = item.deletedFor?.length || 0;
                          const isVanished =
                            item.expiresAt &&
                            new Date(item.expiresAt).getTime() <= Date.now();

                          return (
                            <div
                              key={item._id}
                              className={`flex flex-col ${
                                fromSelected ? "items-end" : "items-start"
                              }`}
                            >
                              <div
                                className={`max-w-[90%] sm:max-w-[80%] rounded-2xl border p-3 shadow-sm ${
                                  item.isDeletedForEveryone
                                    ? "bg-rose-50 border-rose-300"
                                    : fromSelected
                                    ? "bg-gradient-to-br from-rose-500 to-pink-500 text-white border-rose-400"
                                    : "bg-slate-50 border-slate-200 text-slate-800"
                                }`}
                              >
                                <div
                                  className={`flex flex-wrap items-center gap-1.5 text-[10px] mb-1 ${
                                    item.isDeletedForEveryone || !fromSelected
                                      ? "text-slate-500"
                                      : "text-rose-100"
                                  }`}
                                >
                                  <span className="font-bold">
                                    @{item.sender?.username || "unknown"}
                                  </span>
                                  <span>• {formatDateTime(item.createdAt)}</span>
                                  {item.isEdited && (
                                    <span className="italic">(edited)</span>
                                  )}
                                  {item.isDeletedForEveryone && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-rose-200 text-rose-700 font-bold inline-flex items-center gap-1">
                                      <FaBan className="text-[8px]" />
                                      Deleted for everyone
                                    </span>
                                  )}
                                  {deletedForCount > 0 && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700 font-bold">
                                      Hidden ({deletedForCount})
                                    </span>
                                  )}
                                  {isVanished && (
                                    <span className="px-1.5 py-0.5 rounded-full bg-purple-100 text-purple-700 font-bold">
                                      ⏱ Vanished (30s)
                                    </span>
                                  )}
                                </div>

                                {item.message && (
                                  <p
                                    className={`text-xs sm:text-sm break-words ${
                                      item.isDeletedForEveryone
                                        ? "text-slate-800"
                                        : ""
                                    }`}
                                  >
                                    {item.message}
                                  </p>
                                )}

                                {item.image && (
                                  <a
                                    href={item.image}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="block mt-2"
                                  >
                                    <img
                                      src={item.image}
                                      alt="attachment"
                                      className="w-36 h-36 object-cover rounded-xl border border-white/40"
                                    />
                                  </a>
                                )}

                                {item.audio && (
                                  <div className="mt-2 bg-white/90 rounded-xl">
                                    <VoiceNotePlayer
                                      src={item.audio}
                                      initialDuration={item.audioDuration || 0}
                                      isSender={false}
                                    />
                                  </div>
                                )}

                                <div className="mt-2 flex justify-end">
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteOne(item._id)}
                                    disabled={deletingId === item._id}
                                    className={`px-2 py-1 rounded-lg text-[10px] font-semibold flex items-center gap-1 transition cursor-pointer ${
                                      fromSelected && !item.isDeletedForEveryone
                                        ? "bg-white/20 hover:bg-red-600 text-white"
                                        : "bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200"
                                    }`}
                                  >
                                    <FaTrash className="text-[9px]" />
                                    {deletingId === item._id
                                      ? "Deleting..."
                                      : "Delete DB"}
                                  </button>
                                </div>
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <p className="text-xs text-slate-400 py-14 text-center">
                          No messages in this conversation.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              /* All Users List */
              <div className="space-y-4">
                <div className="bg-white rounded-2xl border border-rose-100 p-3.5 shadow-sm flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[200px]">
                    <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      placeholder="Search users by name, @username, or email..."
                      className="w-full bg-rose-50/60 border border-rose-100 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={fetchAdminData}
                    disabled={loading}
                    className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <FaSyncAlt className={loading ? "animate-spin" : ""} />
                    Refresh
                  </button>
                </div>

                {users.length > 0 ? (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {users.map((u) => {
                      const sharing = Boolean(
                        u.locationSharing?.enabled &&
                          typeof u.locationSharing.lat === "number"
                      );
                      return (
                        <div
                          key={u._id}
                          onClick={() => openUserInspector(u._id)}
                          className="bg-white rounded-2xl border border-rose-100 hover:border-rose-300 hover:shadow-md p-4 shadow-sm cursor-pointer transition flex flex-col gap-3"
                        >
                          <div className="flex items-center gap-3">
                            <div className="relative shrink-0">
                              <img
                                src={u.image || dp}
                                alt={u.username}
                                className="w-12 h-12 rounded-full object-cover ring-2 ring-rose-100"
                              />
                              {u.isOnline && (
                                <span className="absolute bottom-0 right-0 w-3 h-3 bg-emerald-500 rounded-full border-2 border-white" />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <h3 className="text-sm font-bold text-slate-800 truncate">
                                  {u.name || u.username}
                                </h3>
                                {u.role === "admin" && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-700">
                                    ADMIN
                                  </span>
                                )}
                              </div>
                              <p className="text-xs text-rose-500 font-medium truncate">
                                @{u.username}
                              </p>
                              <p className="text-[11px] text-slate-400 truncate">
                                {u.email}
                              </p>
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-rose-50 text-[11px]">
                            <span className="text-slate-500 font-medium">
                              {u.friendsCount} friends • {u.messageCount} msgs
                            </span>

                            {sharing ? (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 font-semibold inline-flex items-center gap-1">
                                <FaMapMarkerAlt className="text-[9px]" />
                                Live
                              </span>
                            ) : (
                              <span className="text-slate-400">No live loc</span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <div className="bg-white rounded-2xl border border-rose-100 py-14 text-center">
                    <p className="text-sm font-semibold text-slate-700">
                      {loading ? "Loading users..." : "No users found"}
                    </p>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ===== TAB 2: LIVE MAP ===== */}
        {activeTab === "locations" && (
          <div className="mt-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 px-1">
              <p className="text-xs text-slate-500">
                Real-time map of users who actively opted in to share their live
                location.
              </p>
              <button
                type="button"
                onClick={fetchLocations}
                className="px-3 py-1.5 rounded-xl bg-white border border-rose-100 text-rose-500 text-xs font-semibold flex items-center gap-1.5 hover:bg-rose-50 transition cursor-pointer"
              >
                <FaSyncAlt />
                Refresh Map
              </button>
            </div>

            <AdminLiveMap locations={locations} focusedUserId={focusedUserId} />

            {locations.length > 0 ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {locations.map((u) => {
                  const loc = u.locationSharing;
                  const mapUrl = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;
                  const isFocused = String(focusedUserId) === String(u._id);
                  return (
                    <div
                      key={u._id}
                      onClick={() => setFocusedUserId(u._id)}
                      className={`bg-white rounded-2xl border p-4 shadow-sm flex items-center gap-3.5 cursor-pointer transition ${
                        isFocused
                          ? "border-rose-400 ring-2 ring-rose-100"
                          : "border-emerald-100 hover:border-rose-200"
                      }`}
                    >
                      <div className="relative shrink-0">
                        <img
                          src={u.image || dp}
                          alt={u.username}
                          className="w-12 h-12 rounded-full object-cover ring-2 ring-emerald-200"
                        />
                        <span className="absolute bottom-0 right-0 w-3.5 h-3.5 bg-emerald-500 rounded-full border-2 border-white animate-pulse" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm font-bold text-slate-800 truncate">
                          {u.name || u.username}
                        </h3>
                        <p className="text-xs text-slate-400">@{u.username}</p>

                        <p className="text-[11px] font-mono text-slate-600 mt-1">
                          {loc.lat.toFixed(5)}, {loc.lng.toFixed(5)}
                          {loc.accuracy != null && ` (±${loc.accuracy}m)`}
                        </p>
                        <p className="text-[10px] text-emerald-600 mt-0.5 flex flex-wrap items-center gap-1.5">
                          <span>Updated: {formatDateTime(loc.updatedAt)}</span>
                          <span
                            className={`px-1.5 py-0.5 rounded-full font-semibold ${
                              loc.mode === "background"
                                ? "bg-emerald-100 text-emerald-700"
                                : "bg-sky-100 text-sky-700"
                            }`}
                          >
                            {loc.mode === "background"
                              ? "APK • Always"
                              : "Web • Open"}
                          </span>
                        </p>
                      </div>

                      <div className="flex flex-col gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openUserInspector(u._id);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-500 text-rose-500 hover:text-white border border-rose-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <FaComments className="text-[10px]" />
                          Chats
                        </button>

                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFocusedUserId(u._id);
                          }}
                          className="px-2.5 py-1.5 rounded-xl bg-slate-50 hover:bg-slate-200 text-slate-600 border border-slate-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition cursor-pointer"
                        >
                          <FaCrosshairs className="text-[10px]" />
                          Focus
                        </button>

                        <a
                          href={mapUrl}
                          target="_blank"
                          rel="noreferrer"
                          onClick={(e) => e.stopPropagation()}
                          className="px-2.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-500 text-emerald-600 hover:text-white border border-emerald-200 text-[11px] font-semibold flex items-center justify-center gap-1 transition"
                        >
                          <FaExternalLinkAlt className="text-[9px]" />
                          Maps
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-rose-100 py-10 text-center">
                <p className="text-sm font-semibold text-slate-700">
                  No users are sharing location right now
                </p>
                <p className="text-xs text-slate-400 mt-1">
                  Markers appear automatically after a user taps &quot;Allow
                  Sharing&quot; in the consent popup and their browser/device
                  sends a GPS fix.
                </p>
              </div>
            )}
          </div>
        )}

        {/* ===== TAB 3: MESSAGES & MEDIA ===== */}
        {activeTab === "messages" && (
          <>
            <div className="mt-5 bg-white rounded-2xl border border-rose-100 p-3.5 shadow-sm space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative flex-1 min-w-[200px]">
                  <FaSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 text-xs" />
                  <input
                    type="text"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search message text or @username..."
                    className="w-full bg-rose-50/60 border border-rose-100 rounded-xl pl-9 pr-3 py-2.5 text-sm text-slate-700 outline-none placeholder:text-slate-400 focus:bg-white focus:border-rose-300 focus:ring-2 focus:ring-rose-100 transition"
                  />
                </div>

                <label className="flex items-center gap-2 text-xs sm:text-sm font-medium text-slate-600 cursor-pointer select-none px-2">
                  <input
                    type="checkbox"
                    checked={deletedOnly}
                    onChange={(e) => setDeletedOnly(e.target.checked)}
                    className="accent-rose-500 w-4 h-4 cursor-pointer"
                  />
                  Deleted for everyone / hidden
                </label>

                <button
                  type="button"
                  onClick={fetchAdminData}
                  disabled={loading}
                  className="px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-500 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  <FaSyncAlt className={loading ? "animate-spin" : ""} />
                  Refresh
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {TYPE_FILTERS.map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setTypeFilter(f.id)}
                    className={`px-3 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer ${
                      typeFilter === f.id
                        ? "bg-rose-500 text-white shadow-sm"
                        : "bg-rose-50 text-slate-600 hover:bg-rose-100 hover:text-rose-600"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 space-y-2.5">
              {messages.length > 0 ? (
                messages.map((item) => {
                  const deletedForCount = item.deletedFor?.length || 0;
                  const isVanished =
                    item.expiresAt &&
                    new Date(item.expiresAt).getTime() <= Date.now();
                  return (
                    <div
                      key={item._id}
                      className={`bg-white rounded-2xl border p-4 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        item.isDeletedForEveryone
                          ? "border-rose-300 bg-rose-50/30"
                          : "border-rose-100"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs">
                          <button
                            type="button"
                            onClick={() =>
                              item.sender?._id &&
                              openUserInspector(item.sender._id)
                            }
                            className="font-bold text-rose-600 hover:underline cursor-pointer"
                          >
                            @{item.sender?.username || "unknown"}
                          </button>
                          <span className="text-slate-400">→</span>
                          <button
                            type="button"
                            onClick={() =>
                              item.reciver?._id &&
                              openUserInspector(item.reciver._id)
                            }
                            className="font-bold text-slate-700 hover:underline cursor-pointer"
                          >
                            @{item.reciver?.username || "unknown"}
                          </button>
                          <span className="text-slate-400">
                            • {formatDateTime(item.createdAt)}
                          </span>

                          {item.isEdited && (
                            <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-semibold text-[10px]">
                              edited
                            </span>
                          )}

                          {item.messageType === "call" && (
                            <span className="px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-600 font-semibold text-[10px]">
                              {item.callInfo?.callType || "call"} •{" "}
                              {item.callInfo?.status || "log"}
                            </span>
                          )}

                          {(item.messageType === "audio" || item.audio) && (
                            <span className="px-2 py-0.5 rounded-full bg-pink-50 text-pink-600 font-semibold text-[10px]">
                              voice note
                            </span>
                          )}

                          {item.isDeletedForEveryone && (
                            <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-600 font-semibold text-[10px] inline-flex items-center gap-1">
                              <FaBan className="text-[9px]" />
                              Deleted for everyone (original visible to admin)
                            </span>
                          )}

                          {deletedForCount > 0 && (
                            <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 font-semibold text-[10px]">
                              Hidden for {deletedForCount} user
                              {deletedForCount > 1 ? "s" : ""}
                            </span>
                          )}

                          {isVanished && (
                            <span className="px-2 py-0.5 rounded-full bg-purple-100 text-purple-700 font-semibold text-[10px]">
                              ⏱ Vanished after 30s (visible to admin)
                            </span>
                          )}
                        </div>

                        {item.message && (
                          <p className="text-sm text-slate-800 mt-1.5 break-words">
                            {item.message}
                          </p>
                        )}

                        {item.image && (
                          <a
                            href={item.image}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-block mt-2"
                          >
                            <img
                              src={item.image}
                              alt="attachment"
                              className="w-28 h-28 object-cover rounded-xl border border-rose-200 hover:opacity-90 transition"
                            />
                          </a>
                        )}

                        {item.audio && (
                          <div className="mt-2 w-fit max-w-full bg-rose-50 border border-rose-200 rounded-2xl">
                            <VoiceNotePlayer
                              src={item.audio}
                              initialDuration={item.audioDuration || 0}
                              isSender={false}
                            />
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleDeleteOne(item._id)}
                        disabled={deletingId === item._id}
                        className="shrink-0 self-end sm:self-center px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-600 text-red-600 hover:text-white border border-red-200 text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                      >
                        <FaTrash className="text-[11px]" />
                        {deletingId === item._id
                          ? "Deleting..."
                          : "Delete from DB"}
                      </button>
                    </div>
                  );
                })
              ) : (
                <div className="bg-white rounded-2xl border border-rose-100 py-14 text-center">
                  <p className="text-sm font-semibold text-slate-700">
                    {loading ? "Loading messages..." : "No messages found"}
                  </p>
                  <p className="text-xs text-slate-400 mt-1">
                    {deletedOnly
                      ? "No soft-deleted messages in database right now"
                      : "Database has no matching messages"}
                  </p>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default AdminPanel;
