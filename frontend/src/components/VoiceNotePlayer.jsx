import React, { useEffect, useRef, useState } from "react";
import { FaPause, FaPlay } from "react-icons/fa6";

function formatAudioTime(sec = 0) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function VoiceNotePlayer({ src, initialDuration = 0, isSender = false }) {
  const audioRef = useRef(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(initialDuration || 0);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;

    const onLoaded = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        setDuration(audio.duration);
      }
    };
    const onTimeUpdate = () => setCurrentTime(audio.currentTime || 0);
    const onEnded = () => {
      setIsPlaying(false);
      setCurrentTime(0);
    };

    audio.addEventListener("loadedmetadata", onLoaded);
    audio.addEventListener("timeupdate", onTimeUpdate);
    audio.addEventListener("ended", onEnded);

    return () => {
      audio.removeEventListener("loadedmetadata", onLoaded);
      audio.removeEventListener("timeupdate", onTimeUpdate);
      audio.removeEventListener("ended", onEnded);
    };
  }, [src]);

  const togglePlay = () => {
    const audio = audioRef.current;
    if (!audio) return;
    if (isPlaying) {
      audio.pause();
      setIsPlaying(false);
    } else {
      audio
        .play()
        .then(() => setIsPlaying(true))
        .catch(() => setIsPlaying(false));
    }
  };

  const handleSeek = (e) => {
    const audio = audioRef.current;
    if (!audio || !duration) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    audio.currentTime = ratio * duration;
    setCurrentTime(audio.currentTime);
  };

  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="flex items-center gap-2.5 px-3 py-2.5 min-w-[200px] sm:min-w-[230px]">
      <audio ref={audioRef} src={src} preload="metadata" className="hidden" />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? "Pause voice note" : "Play voice note"}
        className={`shrink-0 w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer active:scale-95 ${
          isSender
            ? "bg-white/25 hover:bg-white/35 text-white"
            : "bg-rose-500 hover:bg-rose-600 text-white"
        }`}
      >
        {isPlaying ? (
          <FaPause className="text-xs" />
        ) : (
          <FaPlay className="text-xs ml-0.5" />
        )}
      </button>

      <div className="flex-1 min-w-0">
        {/* Clickable progress bar */}
        <div
          onClick={handleSeek}
          className={`h-1.5 rounded-full cursor-pointer overflow-hidden ${
            isSender ? "bg-white/30" : "bg-rose-100"
          }`}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-100 ${
              isSender ? "bg-white" : "bg-rose-500"
            }`}
            style={{ width: `${progress}%` }}
          />
        </div>

        <div
          className={`flex items-center justify-between text-[10px] mt-1 font-mono ${
            isSender ? "text-rose-100" : "text-slate-400"
          }`}
        >
          <span>{formatAudioTime(isPlaying ? currentTime : 0)}</span>
          <span>{formatAudioTime(duration)}</span>
        </div>
      </div>
    </div>
  );
}

export default VoiceNotePlayer;
