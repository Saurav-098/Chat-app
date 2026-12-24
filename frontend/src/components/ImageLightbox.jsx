import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FaDownload,
  FaSearchMinus,
  FaSearchPlus,
  FaTimes,
  FaUndo,
} from "react-icons/fa";

const MIN_SCALE = 1;
const MAX_SCALE = 4;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function ImageLightbox({ isOpen, src, title = "Photo", subtitle = "", onClose }) {
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const dragStartRef = useRef({ x: 0, y: 0 });
  const offsetStartRef = useRef({ x: 0, y: 0 });
  const pinchStartDistRef = useRef(null);
  const pinchStartScaleRef = useRef(1);

  const resetView = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    if (isOpen) {
      resetView();
    }
  }, [isOpen, src, resetView]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === "Escape") onClose?.();
      if (e.key === "+" || e.key === "=") {
        setScale((s) => clamp(Number((s + 0.5).toFixed(2)), MIN_SCALE, MAX_SCALE));
      }
      if (e.key === "-") {
        setScale((s) => {
          const next = clamp(Number((s - 0.5).toFixed(2)), MIN_SCALE, MAX_SCALE);
          if (next === 1) setOffset({ x: 0, y: 0 });
          return next;
        });
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen || !src) return null;

  const zoomBy = (delta) => {
    setScale((prev) => {
      const next = clamp(Number((prev + delta).toFixed(2)), MIN_SCALE, MAX_SCALE);
      if (next === 1) setOffset({ x: 0, y: 0 });
      return next;
    });
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.25 : -0.25;
    zoomBy(delta);
  };

  const handleDoubleClick = (e) => {
    e.stopPropagation();
    if (scale > 1) {
      resetView();
    } else {
      setScale(2.5);
    }
  };

  const handlePointerDown = (e) => {
    if (scale <= 1) return;
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    offsetStartRef.current = { ...offset };
  };

  const handlePointerMove = (e) => {
    if (!isDragging || scale <= 1) return;
    setOffset({
      x: offsetStartRef.current.x + (e.clientX - dragStartRef.current.x),
      y: offsetStartRef.current.y + (e.clientY - dragStartRef.current.y),
    });
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  // Mobile pinch-to-zoom support
  const handleTouchStart = (e) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchStartDistRef.current = Math.hypot(dx, dy);
      pinchStartScaleRef.current = scale;
    }
  };

  const handleTouchMove = (e) => {
    if (e.touches.length === 2 && pinchStartDistRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      const next = clamp(
        Number(((dist / pinchStartDistRef.current) * pinchStartScaleRef.current).toFixed(2)),
        MIN_SCALE,
        MAX_SCALE
      );
      setScale(next);
      if (next === 1) setOffset({ x: 0, y: 0 });
    }
  };

  const handleTouchEnd = () => {
    pinchStartDistRef.current = null;
  };

  return (
    <div
      className="fixed inset-0 z-[80] bg-slate-950/92 backdrop-blur-md flex flex-col select-none"
      onClick={onClose}
      onWheel={handleWheel}
    >
      {/* Top Bar */}
      <div
        className="relative z-10 px-4 sm:px-6 py-3.5 bg-gradient-to-b from-black/70 to-transparent flex items-center justify-between gap-3 text-white"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 min-w-0">
          <img
            src={src}
            alt={title}
            className="w-9 h-9 rounded-full object-cover border border-rose-300/70 shrink-0"
          />
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-semibold truncate">
              {title}
            </h3>
            {subtitle && (
              <p className="text-[11px] text-rose-200 truncate">{subtitle}</p>
            )}
          </div>
        </div>

        {/* Zoom & Action Controls */}
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={() => zoomBy(-0.5)}
            disabled={scale <= MIN_SCALE}
            title="Zoom out (-)"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <FaSearchMinus className="text-xs" />
          </button>

          <span className="min-w-[46px] text-center text-xs font-mono font-semibold text-rose-100">
            {Math.round(scale * 100)}%
          </span>

          <button
            type="button"
            onClick={() => zoomBy(0.5)}
            disabled={scale >= MAX_SCALE}
            title="Zoom in (+)"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <FaSearchPlus className="text-xs" />
          </button>

          {scale > 1 && (
            <button
              type="button"
              onClick={resetView}
              title="Reset zoom"
              className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
            >
              <FaUndo className="text-xs" />
            </button>
          )}

          <a
            href={src}
            download
            target="_blank"
            rel="noreferrer"
            title="Open / Download image"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-rose-500 flex items-center justify-center transition"
          >
            <FaDownload className="text-xs" />
          </a>

          <button
            type="button"
            onClick={onClose}
            title="Close (Esc)"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-rose-500 flex items-center justify-center transition cursor-pointer"
          >
            <FaTimes className="text-sm" />
          </button>
        </div>
      </div>

      {/* Interactive Zoomable Image Canvas */}
      <div
        className="flex-1 min-h-0 flex items-center justify-center overflow-hidden p-4"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <img
          src={src}
          alt={title}
          draggable={false}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={handleDoubleClick}
          onPointerDown={handlePointerDown}
          style={{
            transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
            transition: isDragging ? "none" : "transform 160ms ease-out",
          }}
          className={`max-w-full max-h-[82vh] object-contain rounded-2xl shadow-2xl ${
            scale > 1
              ? isDragging
                ? "cursor-grabbing"
                : "cursor-grab"
              : "cursor-zoom-in"
          }`}
        />
      </div>

      {/* Subtle Bottom Hint */}
      <div
        className="pb-4 text-center text-[11px] text-white/50 pointer-events-none"
      >
        Double-click, scroll, or pinch to zoom • Drag when zoomed
      </div>
    </div>
  );
}

export default ImageLightbox;
