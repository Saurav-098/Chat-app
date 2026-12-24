import React, { useEffect, useRef } from "react";
import { FaPhone, FaPhoneSlash, FaVideo } from "react-icons/fa6";
import CountdownBadge from "./CountdownBadge";

function formatDuration(seconds = 0) {
  if (!seconds || seconds <= 0) return "";
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs}s`;
  return `${mins}m ${secs.toString().padStart(2, "0")}s`;
}

function formatTime(isoDate) {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function CallLogMessage({
  isSender,
  callInfo,
  createdAt,
  expiresAt = null,
  remainingMs = null,
  onExpired,
  onCallAgain,
}) {
  const scroll = useRef(null);

  useEffect(() => {
    scroll.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const callType = callInfo?.callType === "audio" ? "audio" : "video";
  const status = callInfo?.status || "missed";
  const duration = callInfo?.duration || 0;

  const isDeclined = status === "declined";
  const isMissed = status === "missed";
  const isCompleted = status === "completed";

  const title = isSender
    ? callType === "video"
      ? "Outgoing video call"
      : "Outgoing audio call"
    : callType === "video"
    ? "Incoming video call"
    : "Incoming audio call";

  const subtitle = isDeclined
    ? isSender
      ? "Call declined"
      : "Declined"
    : isMissed
    ? isSender
      ? "No answer"
      : "Missed call"
    : formatDuration(duration) || "Completed";

  const iconBgClass = isDeclined
    ? "bg-rose-100 text-rose-500"
    : isMissed
    ? "bg-amber-100 text-amber-600"
    : "bg-emerald-100 text-emerald-600";

  const subtitleClass = isDeclined
    ? "text-rose-500 font-medium"
    : isMissed
    ? "text-amber-600 font-medium"
    : "text-emerald-600 font-medium";

  const CallIcon = isDeclined
    ? FaPhoneSlash
    : callType === "video"
    ? FaVideo
    : FaPhone;

  return (
    <div
      ref={scroll}
      className={`flex px-2 sm:px-3 md:px-4 ${
        isSender ? "justify-end" : "justify-start"
      }`}
    >
      <div
        className={`flex items-center gap-3 px-3.5 py-3 rounded-[20px] border shadow-sm max-w-[85%] sm:max-w-[320px] bg-white ${
          isDeclined
            ? "border-rose-200"
            : isMissed
            ? "border-amber-200"
            : "border-emerald-200"
        } ${isSender ? "rounded-br-[6px]" : "rounded-bl-[6px]"}`}
      >
        {/* Status Icon */}
        <div
          className={`shrink-0 w-10 h-10 rounded-full flex items-center justify-center ${iconBgClass}`}
        >
          <CallIcon className="text-sm" />
        </div>

        {/* Info */}
        <div className="min-w-0 flex-1">
          <p className="text-xs sm:text-sm font-semibold text-slate-800 truncate">
            {title}
          </p>

          <div className="flex items-center gap-2 mt-0.5 text-[11px]">
            <span className={subtitleClass}>{subtitle}</span>
            {createdAt && (
              <span className="text-slate-400">• {formatTime(createdAt)}</span>
            )}
            {expiresAt && (
              <CountdownBadge
                expiresAt={expiresAt}
                remainingMs={remainingMs}
                onExpired={onExpired}
              />
            )}
          </div>
        </div>

        {/* One-tap Call Again */}
        {onCallAgain && (
          <button
            type="button"
            onClick={() => onCallAgain(callType)}
            title={isCompleted ? "Call again" : "Call back"}
            className="shrink-0 w-8 h-8 rounded-full bg-rose-50 hover:bg-rose-500 text-rose-500 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            {callType === "video" ? (
              <FaVideo className="text-xs" />
            ) : (
              <FaPhone className="text-xs" />
            )}
          </button>
        )}
      </div>
    </div>
  );
}

export default CallLogMessage;
