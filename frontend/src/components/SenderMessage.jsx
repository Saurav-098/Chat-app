import React, { useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import {
  FaBan,
  FaCheck,
  FaCheckDouble,
  FaEllipsisV,
  FaPen,
  FaReply,
  FaTrash,
} from "react-icons/fa";
import dp from "../assets/dp.png";
import VoiceNotePlayer from "./VoiceNotePlayer";
import CountdownBadge from "./CountdownBadge";

function getReplyPreview(reply) {
  if (!reply) return "";
  if (reply.isDeletedForEveryone) return "Message deleted";
  if (reply.messageType === "audio" || reply.audio) return "🎤 Voice note";
  if (reply.messageType === "call") return reply.message || "Call";
  if (reply.message) return reply.message;
  if (reply.image) return "📷 Photo";
  return "";
}

function SenderMessage({
  id,
  message,
  image,
  audio,
  audioDuration,
  time,
  status = "sent",
  isRevealed = false,
  expiresAt = null,
  remainingMs = null,
  replyTo,
  isEdited,
  isDeletedForEveryone,
  isHighlighted,
  isAdmin,
  onExpired,
  onReply,
  onEdit,
  onImageClick,
  onJumpToMessage,
  onDeleteForMe,
  onDeleteForEveryone,
  onAdminDelete,
}) {
  const scroll = useRef(null);
  const menuRef = useRef(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const { userData, selectedUser } = useSelector((state) => state.user);
  const myId = String(userData?.user?._id || "");

  useEffect(() => {
    scroll.current?.scrollIntoView({ behavior: "smooth" });
  }, [message, image, audio]);

  useEffect(() => {
    if (!menuOpen) return;
    const handleClickOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [menuOpen]);

  const handleImageScroll = () => {
    scroll.current?.scrollIntoView({ behavior: "smooth" });
  };

  const canEdit = !isDeletedForEveryone && !audio && Boolean(message);
  const replySenderName =
    replyTo && String(replyTo.sender) === myId
      ? "You"
      : selectedUser?.name || selectedUser?.username || "Friend";

  return (
    <div
      id={`msg-${id}`}
      className={`group flex justify-end items-end gap-1.5 sm:gap-2 px-2 sm:px-3 md:px-4 rounded-2xl transition-colors duration-500 ${
        isHighlighted ? "bg-rose-200/50 py-1" : ""
      }`}
    >
      {/* Action Menu */}
      <div className="relative self-center" ref={menuRef}>
        <button
          type="button"
          onClick={() => setMenuOpen((prev) => !prev)}
          aria-label="Message options"
          className={`w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-rose-500 hover:bg-white transition cursor-pointer ${
            menuOpen
              ? "opacity-100 bg-white"
              : "opacity-0 group-hover:opacity-100 focus:opacity-100"
          }`}
        >
          <FaEllipsisV className="text-xs" />
        </button>

        {menuOpen && (
          <div className="absolute right-0 bottom-8 z-30 w-48 bg-white border border-rose-100 rounded-2xl shadow-[0_10px_30px_rgba(244,63,94,0.16)] overflow-hidden py-1">
            {!isDeletedForEveryone && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onReply?.();
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer"
              >
                <FaReply className="text-[11px] text-rose-400" />
                Reply
              </button>
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onEdit?.();
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer"
              >
                <FaPen className="text-[10px] text-rose-400" />
                Edit
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                onDeleteForMe?.();
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-medium text-slate-700 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer"
            >
              <FaTrash className="text-[11px] text-slate-400" />
              Delete for me
            </button>

            {!isDeletedForEveryone && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteForEveryone?.();
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-medium text-rose-500 hover:bg-rose-50 flex items-center gap-2 transition cursor-pointer"
              >
                <FaBan className="text-[11px]" />
                Delete for everyone
              </button>
            )}

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setMenuOpen(false);
                  onAdminDelete?.();
                }}
                className="w-full px-3.5 py-2 text-left text-xs font-semibold text-red-600 hover:bg-red-50 border-t border-rose-100 flex items-center gap-2 transition cursor-pointer"
              >
                <FaTrash className="text-[11px]" />
                Delete from DB (Admin)
              </button>
            )}
          </div>
        )}
      </div>

      {/* Message Bubble */}
      <div
        ref={scroll}
        className={`max-w-[82%] sm:max-w-[70%] md:max-w-[60%] lg:max-w-[52%] rounded-[20px] rounded-br-[6px] overflow-hidden shadow-sm ${
          isDeletedForEveryone
            ? "bg-rose-100/70 border border-rose-200 text-slate-500"
            : "bg-gradient-to-br from-rose-500 to-pink-500 text-white"
        }`}
      >
        {isDeletedForEveryone ? (
          <p className="px-3.5 py-2 text-xs sm:text-sm italic flex items-center gap-1.5">
            <FaBan className="text-xs text-rose-400 shrink-0" />
            You deleted this message
          </p>
        ) : (
          <>
            {/* Quoted Reply */}
            {replyTo && (
              <div
                onClick={() => onJumpToMessage?.(replyTo._id)}
                className="mx-1.5 mt-1.5 px-2.5 py-1.5 rounded-xl bg-black/15 border-l-2 border-white/80 cursor-pointer hover:bg-black/20 transition"
              >
                <p className="text-[10px] font-bold text-rose-100 truncate">
                  {replySenderName}
                </p>
                <p className="text-[11px] text-white/90 truncate">
                  {getReplyPreview(replyTo)}
                </p>
              </div>
            )}

            {image && (
              <div className="p-1">
                <img
                  src={image}
                  alt="sent"
                  onClick={() =>
                    onImageClick?.({
                      src: image,
                      title: "Sent Photo",
                      subtitle: time || "",
                    })
                  }
                  className="block w-full max-w-[260px] sm:max-w-[320px] md:max-w-[350px] max-h-[300px] sm:max-h-[360px] object-cover rounded-[16px] cursor-zoom-in hover:opacity-95 transition"
                  onLoad={handleImageScroll}
                />
              </div>
            )}

            {audio && (
              <VoiceNotePlayer
                src={audio}
                initialDuration={audioDuration}
                isSender
              />
            )}

            {message && (
              <p className="px-3 sm:px-3.5 md:px-4 py-2 sm:py-2.5 text-[13px] sm:text-sm md:text-[15px] leading-relaxed break-words">
                {message}
              </p>
            )}
          </>
        )}

        {(time || !isDeletedForEveryone) && (
          <div
            className={`flex items-center justify-end gap-1.5 px-3 sm:px-3.5 pb-1.5 text-[9px] sm:text-[10px] ${
              isDeletedForEveryone ? "text-slate-400" : "text-rose-100"
            }`}
          >
            {!isDeletedForEveryone && expiresAt && (
              <CountdownBadge
                expiresAt={expiresAt}
                remainingMs={remainingMs}
                onExpired={onExpired}
                light
              />
            )}
            {!isDeletedForEveryone && !isRevealed && !expiresAt && (
              <span className="opacity-85 italic mr-0.5">•</span>
            )}
            {isEdited && !isDeletedForEveryone && (
              <span className="italic opacity-90 mr-0.5">edited</span>
            )}
            {time && <span>{time}</span>}
            {!isDeletedForEveryone && (
              <span
                title={
                  status === "seen"
                    ? "Seen"
                    : status === "delivered"
                    ? "Delivered"
                    : "Sent"
                }
                className="inline-flex items-center ml-0.5"
              >
                {status === "seen" ? (
                  <FaCheckDouble className="text-[11px] text-sky-200" />
                ) : status === "delivered" ? (
                  <FaCheckDouble className="text-[11px] text-rose-100/90" />
                ) : (
                  <FaCheck className="text-[10px] text-rose-100/80" />
                )}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Sender Profile */}
      <img
        src={userData?.user?.image || dp}
        alt="profile"
        onClick={() =>
          onImageClick?.({
            src: userData?.user?.image || dp,
            title: userData?.user?.name || userData?.user?.username || "You",
            subtitle: userData?.user?.username ? `@${userData.user.username}` : "",
          })
        }
        className="w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-full object-cover shrink-0 ring-2 ring-white shadow-sm cursor-pointer"
      />
    </div>
  );
}

export default SenderMessage;
