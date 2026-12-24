import React, { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import dp from "../assets/dp.png";

function escapeHtml(value = "") {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function formatPopupTime(isoDate) {
  if (!isoDate) return "";
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function AdminLiveMap({
  locations = [],
  focusedUserId = null,
  heightClass = "h-[360px] sm:h-[430px]",
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);
  const markersRef = useRef({});
  const hasFittedOnceRef = useRef(false);
  const [tileError, setTileError] = useState(false);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [22.5937, 78.9629],
      zoom: 5,
      zoomControl: true,
    });

    const tiles = L.tileLayer(
      "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png",
      {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19,
      }
    );

    tiles.on("tileerror", () => setTileError(true));
    tiles.on("load", () => setTileError(false));
    tiles.addTo(map);

    layerGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;

    // Fix gray/half-rendered tiles when map mounts inside tabs or animated layouts
    const t1 = setTimeout(() => map.invalidateSize(), 100);
    const t2 = setTimeout(() => map.invalidateSize(), 400);
    const handleResize = () => map.invalidateSize();
    window.addEventListener("resize", handleResize);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener("resize", handleResize);
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
      markersRef.current = {};
      hasFittedOnceRef.current = false;
    };
  }, []);

  // Update markers & accuracy circles whenever locations change
  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    markersRef.current = {};

    const validPoints = [];

    locations.forEach((user) => {
      const loc = user.locationSharing;
      if (
        !loc ||
        typeof loc.lat !== "number" ||
        typeof loc.lng !== "number" ||
        !Number.isFinite(loc.lat) ||
        !Number.isFinite(loc.lng)
      ) {
        return;
      }

      const latLng = [loc.lat, loc.lng];
      validPoints.push(latLng);

      if (loc.accuracy && loc.accuracy > 0 && loc.accuracy < 5000) {
        L.circle(latLng, {
          radius: loc.accuracy,
          color: "#f43f5e",
          fillColor: "#fb7185",
          fillOpacity: 0.16,
          weight: 1.5,
        }).addTo(group);
      }

      const safeAvatar = escapeHtml(user.image || dp);
      const safeName = escapeHtml(user.name || user.username || "User");
      const safeUsername = escapeHtml(user.username || "user");
      const modeBadge =
        loc.mode === "background" ? "APK • Always" : "Web • Open";
      const mapUrl = `https://www.google.com/maps?q=${loc.lat},${loc.lng}`;

      const icon = L.divIcon({
        className: "ps-live-marker",
        html: `
          <div style="position:relative;width:44px;height:44px;display:flex;align-items:center;justify-content:center;">
            <span style="position:absolute;inset:0;border-radius:9999px;background:rgba(244,63,94,0.34);animation:psPing 1.8s cubic-bezier(0,0,0.2,1) infinite;"></span>
            <img
              src="${safeAvatar}"
              alt="${safeUsername}"
              style="position:relative;width:36px;height:36px;border-radius:9999px;object-fit:cover;border:3px solid #f43f5e;box-shadow:0 4px 12px rgba(244,63,94,0.35);background:#fff;"
            />
          </div>
        `,
        iconSize: [44, 44],
        iconAnchor: [22, 22],
        popupAnchor: [0, -20],
      });

      const marker = L.marker(latLng, { icon }).addTo(group);
      marker.bindPopup(`
        <div style="font-family:system-ui,sans-serif;min-width:170px;">
          <div style="font-weight:700;color:#1e293b;font-size:13px;">${safeName}</div>
          <div style="color:#64748b;font-size:11px;margin-bottom:6px;">@${safeUsername} • ${modeBadge}</div>
          <div style="font-family:monospace;font-size:11px;color:#334155;">
            ${loc.lat.toFixed(5)}, ${loc.lng.toFixed(5)}
          </div>
          <div style="font-size:10px;color:#10b981;margin:4px 0 8px;">
            Updated: ${escapeHtml(formatPopupTime(loc.updatedAt))}
            ${loc.accuracy != null ? ` (±${Math.round(loc.accuracy)}m)` : ""}
          </div>
          <a
            href="${mapUrl}"
            target="_blank"
            rel="noreferrer"
            style="display:inline-block;padding:4px 10px;background:#f43f5e;color:#fff;border-radius:8px;font-size:11px;font-weight:600;text-decoration:none;"
          >
            Open in Google Maps
          </a>
        </div>
      `);

      markersRef.current[String(user._id)] = { marker, latLng };
    });

    map.invalidateSize();

    if (validPoints.length > 0 && !hasFittedOnceRef.current) {
      hasFittedOnceRef.current = true;
      if (validPoints.length === 1) {
        map.setView(validPoints[0], 15);
      } else {
        map.fitBounds(validPoints, { padding: [50, 50], maxZoom: 15 });
      }
    }
  }, [locations]);

  // Smooth fly-to when admin clicks a user card
  useEffect(() => {
    if (!focusedUserId || !mapRef.current) return;
    const entry = markersRef.current[String(focusedUserId)];
    if (!entry) return;
    mapRef.current.flyTo(entry.latLng, 16, { duration: 0.7 });
    entry.marker.openPopup();
  }, [focusedUserId]);

  return (
    <div className="relative bg-white rounded-3xl border border-rose-100 shadow-sm overflow-hidden">
      <style>{`
        @keyframes psPing {
          75%, 100% { transform: scale(1.65); opacity: 0; }
        }
      `}</style>

      <div ref={containerRef} className={`w-full ${heightClass} z-0`} />

      {tileError && (
        <div className="absolute top-3 left-1/2 -translate-x-1/2 z-[400] bg-amber-50 border border-amber-200 text-amber-800 text-xs font-medium px-3 py-1.5 rounded-full shadow-sm">
          Map tiles could not load (check internet / OpenStreetMap access).
          Google Maps link still works below.
        </div>
      )}
    </div>
  );
}

export default AdminLiveMap;
