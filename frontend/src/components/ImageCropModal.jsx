import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  FaCheck,
  FaRedo,
  FaSearchMinus,
  FaSearchPlus,
  FaTimes,
} from "react-icons/fa";

const CROP_BOX_SIZE = 272;
const OUTPUT_SIZE = 512;

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function ImageCropModal({ isOpen, imageSrc, onCancel, onConfirm }) {
  const [naturalSize, setNaturalSize] = useState({ width: 0, height: 0 });
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0); // 0, 90, 180, 270
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [processing, setProcessing] = useState(false);

  const imgRef = useRef(null);
  const dragStartRef = useRef({ x: 0, y: 0 });
  const offsetStartRef = useRef({ x: 0, y: 0 });

  useEffect(() => {
    if (isOpen) {
      setZoom(1);
      setRotation(0);
      setOffset({ x: 0, y: 0 });
      setNaturalSize({ width: 0, height: 0 });
    }
  }, [isOpen, imageSrc]);

  // Compute rendered image dimensions at zoom=1 so it always covers the circular crop area
  const getBaseSize = useCallback(() => {
    if (!naturalSize.width || !naturalSize.height) {
      return { w: CROP_BOX_SIZE, h: CROP_BOX_SIZE };
    }
    const swapped = rotation % 180 !== 0;
    const effW = swapped ? naturalSize.height : naturalSize.width;
    const effH = swapped ? naturalSize.width : naturalSize.height;
    const scaleToCover = Math.max(CROP_BOX_SIZE / effW, CROP_BOX_SIZE / effH);
    return {
      w: effW * scaleToCover,
      h: effH * scaleToCover,
    };
  }, [naturalSize, rotation]);

  const clampOffset = useCallback(
    (nextOffset, targetZoom = zoom) => {
      const { w, h } = getBaseSize();
      const maxX = Math.max(0, (w * targetZoom - CROP_BOX_SIZE) / 2);
      const maxY = Math.max(0, (h * targetZoom - CROP_BOX_SIZE) / 2);
      return {
        x: clamp(nextOffset.x, -maxX, maxX),
        y: clamp(nextOffset.y, -maxY, maxY),
      };
    },
    [getBaseSize, zoom]
  );

  const updateZoom = (newZoom) => {
    const clampedZ = clamp(Number(newZoom.toFixed(2)), 1, 3);
    setZoom(clampedZ);
    setOffset((prev) => clampOffset(prev, clampedZ));
  };

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360;
    setRotation(nextRot);
    setOffset({ x: 0, y: 0 });
  };

  const handlePointerDown = (e) => {
    e.preventDefault();
    setIsDragging(true);
    dragStartRef.current = { x: e.clientX, y: e.clientY };
    offsetStartRef.current = { ...offset };
  };

  const handlePointerMove = (e) => {
    if (!isDragging) return;
    const next = {
      x: offsetStartRef.current.x + (e.clientX - dragStartRef.current.x),
      y: offsetStartRef.current.y + (e.clientY - dragStartRef.current.y),
    };
    setOffset(clampOffset(next));
  };

  const handlePointerUp = () => {
    setIsDragging(false);
  };

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.15 : -0.15;
    updateZoom(zoom + delta);
  };

  const handleApplyCrop = async () => {
    const img = imgRef.current;
    if (!img || !naturalSize.width) return;

    setProcessing(true);
    try {
      const canvas = document.createElement("canvas");
      canvas.width = OUTPUT_SIZE;
      canvas.height = OUTPUT_SIZE;
      const ctx = canvas.getContext("2d");

      const ratio = OUTPUT_SIZE / CROP_BOX_SIZE;
      const swapped = rotation % 180 !== 0;
      const effW = swapped ? naturalSize.height : naturalSize.width;
      const effH = swapped ? naturalSize.width : naturalSize.height;
      const coverScale = Math.max(CROP_BOX_SIZE / effW, CROP_BOX_SIZE / effH);
      const finalScale = coverScale * zoom * ratio;

      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, OUTPUT_SIZE, OUTPUT_SIZE);

      ctx.save();
      ctx.translate(
        OUTPUT_SIZE / 2 + offset.x * ratio,
        OUTPUT_SIZE / 2 + offset.y * ratio
      );
      ctx.rotate((rotation * Math.PI) / 180);
      ctx.scale(finalScale, finalScale);
      ctx.drawImage(
        img,
        -naturalSize.width / 2,
        -naturalSize.height / 2,
        naturalSize.width,
        naturalSize.height
      );
      ctx.restore();

      const blob = await new Promise((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92)
      );
      if (!blob) return;

      const croppedFile = new File([blob], `profile-${Date.now()}.jpg`, {
        type: "image/jpeg",
      });
      const previewUrl = URL.createObjectURL(croppedFile);
      onConfirm?.(croppedFile, previewUrl);
    } finally {
      setProcessing(false);
    }
  };

  if (!isOpen || !imageSrc) return null;

  // Un-rotated natural aspect base size for CSS display before CSS rotate()
  const baseCover =
    naturalSize.width && naturalSize.height
      ? Math.max(
          CROP_BOX_SIZE /
            (rotation % 180 !== 0 ? naturalSize.height : naturalSize.width),
          CROP_BOX_SIZE /
            (rotation % 180 !== 0 ? naturalSize.width : naturalSize.height)
        )
      : 1;
  const drawW = naturalSize.width
    ? naturalSize.width * baseCover
    : CROP_BOX_SIZE;
  const drawH = naturalSize.height
    ? naturalSize.height * baseCover
    : CROP_BOX_SIZE;

  return (
    <div className="fixed inset-0 z-[75] bg-slate-950/75 backdrop-blur-sm flex items-center justify-center p-4 select-none">
      <div className="w-full max-w-sm bg-white rounded-[28px] border border-rose-100 shadow-[0_24px_60px_rgba(244,63,94,0.25)] overflow-hidden">
        {/* Header */}
        <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-5 py-4 flex items-center justify-between text-white">
          <div>
            <h2 className="text-base font-bold leading-tight">
              Adjust Profile Photo
            </h2>
            <p className="text-[11px] text-rose-100">
              Drag to reposition • Pinch or slide to zoom
            </p>
          </div>

          <button
            type="button"
            onClick={onCancel}
            aria-label="Cancel crop"
            className="w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer"
          >
            <FaTimes className="text-xs" />
          </button>
        </div>

        {/* Crop Viewport */}
        <div className="p-5 flex flex-col items-center gap-4">
          <div
            onWheel={handleWheel}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onPointerLeave={handlePointerUp}
            style={{ width: CROP_BOX_SIZE, height: CROP_BOX_SIZE }}
            className={`relative rounded-2xl overflow-hidden bg-slate-900 touch-none ${
              isDragging ? "cursor-grabbing" : "cursor-grab"
            }`}
          >
            {/* Image */}
            <img
              ref={imgRef}
              src={imageSrc}
              alt="Crop preview"
              draggable={false}
              onLoad={(e) =>
                setNaturalSize({
                  width: e.currentTarget.naturalWidth,
                  height: e.currentTarget.naturalHeight,
                })
              }
              style={{
                width: drawW,
                height: drawH,
                maxWidth: "none",
                maxHeight: "none",
                transform: `translate(-50%, -50%) translate(${offset.x}px, ${offset.y}px) rotate(${rotation}deg) scale(${zoom})`,
              }}
              className="absolute left-1/2 top-1/2 pointer-events-none"
            />

            {/* Circular Mask Overlay (dims outer corners like WhatsApp) */}
            <div
              className="absolute inset-0 pointer-events-none rounded-full border-2 border-white shadow-[0_0_0_9999px_rgba(15,23,42,0.58)]"
            />
          </div>

          {/* Zoom & Rotate Controls */}
          <div className="w-full flex items-center gap-2.5 px-1">
            <button
              type="button"
              onClick={() => updateZoom(zoom - 0.2)}
              disabled={zoom <= 1}
              className="w-8 h-8 rounded-full bg-rose-50 text-rose-500 hover:bg-rose-100 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
              title="Zoom out"
            >
              <FaSearchMinus className="text-xs" />
            </button>

            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => updateZoom(parseFloat(e.target.value))}
              className="flex-1 accent-rose-500 cursor-pointer"
            />

            <button
              type="button"
              onClick={() => updateZoom(zoom + 0.2)}
              disabled={zoom >= 3}
              className="w-8 h-8 rounded-full bg-rose-50 text-rose-500 hover:bg-rose-100 flex items-center justify-center transition cursor-pointer disabled:opacity-40"
              title="Zoom in"
            >
              <FaSearchPlus className="text-xs" />
            </button>

            <button
              type="button"
              onClick={handleRotate}
              className="w-8 h-8 rounded-full bg-rose-50 text-rose-500 hover:bg-rose-100 flex items-center justify-center transition cursor-pointer"
              title="Rotate 90°"
            >
              <FaRedo className="text-xs" />
            </button>
          </div>

          {/* Action Buttons */}
          <div className="w-full flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onCancel}
              className="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-semibold transition cursor-pointer"
            >
              Cancel
            </button>

            <button
              type="button"
              onClick={handleApplyCrop}
              disabled={processing || !naturalSize.width}
              className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 hover:opacity-95 text-white text-sm font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-60"
            >
              <FaCheck className="text-xs" />
              {processing ? "Cropping..." : "Apply"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default ImageCropModal;
