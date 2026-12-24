import React, { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import axios from "axios";
import { FaMapMarkerAlt, FaStopCircle, FaTimes } from "react-icons/fa";
import { serverUrl } from "../main";

// Detect Capacitor native Android/iOS APK runtime safely (works with zero hard plugin imports)
function getNativeBackgroundGeo() {
  try {
    const cap = window.Capacitor;
    if (!cap || !cap.isNativePlatform?.()) return null;
    if (cap.Plugins?.BackgroundGeolocation) {
      return cap.Plugins.BackgroundGeolocation;
    }
    if (typeof cap.registerPlugin === "function") {
      return cap.registerPlugin("BackgroundGeolocation");
    }
    return null;
  } catch {
    return null;
  }
}

const LocationConsentManager = () => {
  const { userData, socket } = useSelector((state) => state.user);
  const currentUser = userData?.user || userData;
  const userId = currentUser?._id ? String(currentUser._id) : null;

  const [showPopup, setShowPopup] = useState(false);
  const [isSharing, setIsSharing] = useState(false);
  const [sharingMode, setSharingMode] = useState("web"); // "web" | "background"
  const [geoErr, setGeoErr] = useState("");

  const isNativeApk = Boolean(window.Capacitor?.isNativePlatform?.());
  const watchIdRef = useRef(null);
  const nativeWatcherIdRef = useRef(null);
  const lastEmitRef = useRef(0);
  const lastCoordsRef = useRef(null);
  const hasTriedLowAccuracyRef = useRef(false);

  const storageKey = userId ? `ps_location_consent_prompted_${userId}` : null;

  const pushLocation = useCallback(
    async ({ lat, lng, accuracy, mode }, force = false) => {
      const now = Date.now();
      if (!force && lastEmitRef.current > 0 && now - lastEmitRef.current < 4000) {
        return;
      }

      lastCoordsRef.current = { lat, lng, accuracy, mode };
      lastEmitRef.current = now;

      let sent = false;

      if (socket?.connected) {
        socket.emit("location:update", { lat, lng, accuracy, mode });
        sent = true;
      }

      // Always send via HTTPS on first fix, force sync, or APK background mode so Admin Map never misses a location
      if (force || !sent || mode === "background") {
        try {
          await axios.post(
            `${serverUrl}/api/user/location`,
            { lat, lng, accuracy, mode },
            { withCredentials: true }
          );
          sent = true;
        } catch (err) {
          console.log("HTTP location sync error:", err?.message || err);
        }
      }

      if (!sent) {
        lastEmitRef.current = 0; // allow immediate retry on next tick
      }
    },
    [socket]
  );

  // If socket connects/reconnects while already sharing, push latest coords immediately
  useEffect(() => {
    if (!socket) return;
    const handleConnect = () => {
      if (lastCoordsRef.current) {
        pushLocation(lastCoordsRef.current, true);
      }
    };
    socket.on("connect", handleConnect);
    return () => socket.off("connect", handleConnect);
  }, [socket, pushLocation]);

  const stopSharing = useCallback(
    async (persistStopped = false) => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }

      if (nativeWatcherIdRef.current !== null) {
        const bgGeo = getNativeBackgroundGeo();
        try {
          await bgGeo?.removeWatcher?.({ id: nativeWatcherIdRef.current });
        } catch {
          // Safely ignore cleanup error
        }
        nativeWatcherIdRef.current = null;
      }

      if (persistStopped && storageKey) {
        localStorage.setItem(storageKey, "stopped");
      }

      lastCoordsRef.current = null;
      lastEmitRef.current = 0;
      setIsSharing(false);
      setSharingMode("web");
      setGeoErr("");

      socket?.emit("location:stop");
      axios
        .delete(`${serverUrl}/api/user/location`, { withCredentials: true })
        .catch(() => {});
    },
    [socket, storageKey]
  );

  const startWebSharing = useCallback(
    (highAccuracy = true) => {
      if (!navigator.geolocation) {
        setGeoErr("Your browser does not support location sharing.");
        return;
      }

      setGeoErr("");

      if (watchIdRef.current !== null) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }

      let isFirstFix = true;

      watchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          setIsSharing(true);
          setSharingMode("web");
          setShowPopup(false);
          setGeoErr("");

          pushLocation(
            {
              lat: position.coords.latitude,
              lng: position.coords.longitude,
              accuracy: position.coords.accuracy,
              mode: "web",
            },
            isFirstFix
          );
          isFirstFix = false;
        },
        (error) => {
          console.log("Location sharing error:", error?.code, error?.message);

          // On laptops/desktops, high-accuracy GPS frequently times out -> retry with Wi-Fi/network accuracy!
          if (
            highAccuracy &&
            (error.code === 2 || error.code === 3) &&
            !hasTriedLowAccuracyRef.current
          ) {
            hasTriedLowAccuracyRef.current = true;
            startWebSharing(false);
            return;
          }

          setIsSharing(false);
          if (error.code === 1) {
            socket?.emit("location:stop");
            setGeoErr(
              "Location permission denied. Please allow location in browser site settings."
            );
          } else {
            setGeoErr(
              "Could not get your location right now. Make sure device Location/GPS is turned ON."
            );
          }
        },
        {
          enableHighAccuracy: highAccuracy,
          maximumAge: highAccuracy ? 10000 : 30000,
          timeout: highAccuracy ? 12000 : 20000,
        }
      );
    },
    [socket, pushLocation]
  );

  const startSharing = useCallback(async () => {
    hasTriedLowAccuracyRef.current = false;
    const bgGeo = getNativeBackgroundGeo();

    // Android / iOS Capacitor APK: use background-geolocation plugin when installed
    if (bgGeo && typeof bgGeo.addWatcher === "function") {
      try {
        setGeoErr("");
        if (nativeWatcherIdRef.current !== null) {
          await bgGeo.removeWatcher({ id: nativeWatcherIdRef.current });
          nativeWatcherIdRef.current = null;
        }

        let isFirstFix = true;
        const watcherId = await bgGeo.addWatcher(
          {
            backgroundTitle: "Private Space",
            backgroundMessage:
              "Sharing live location with Admin. Tap to open or stop.",
            requestPermissions: true,
            stale: false,
            distanceFilter: 10,
          },
          (location, error) => {
            if (error) {
              console.log("Background geo error:", error.code || error.message);
              if (error.code === "NOT_AUTHORIZED") {
                setGeoErr(
                  "Location permission not granted. Allow in app settings for always-on sharing."
                );
                stopSharing(false);
              }
              return;
            }

            if (location) {
              setIsSharing(true);
              setSharingMode("background");
              setShowPopup(false);
              setGeoErr("");

              pushLocation(
                {
                  lat: location.latitude,
                  lng: location.longitude,
                  accuracy: location.accuracy,
                  mode: "background",
                },
                isFirstFix
              );
              isFirstFix = false;
            }
          }
        );

        nativeWatcherIdRef.current = watcherId;
        return;
      } catch (err) {
        console.log("Native background plugin fallback to web geo:", err);
      }
    }

    startWebSharing(true);
  }, [pushLocation, startWebSharing, stopSharing]);

  // First visit: show transparent one-time popup.
  // Future visits: if user previously clicked Allow (and hasn't clicked Stop), resume automatically with visible Stop pill.
  useEffect(() => {
    if (!userId || !storageKey) return;

    const consent = localStorage.getItem(storageKey);

    if (!consent) {
      const timer = setTimeout(() => setShowPopup(true), 800);
      return () => clearTimeout(timer);
    }

    if (consent === "allowed") {
      startSharing();
    }
  }, [userId, storageKey, startSharing]);

  // Clean up web watcher on unmount
  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
    };
  }, []);

  const handleAllow = () => {
    if (storageKey) localStorage.setItem(storageKey, "allowed");
    startSharing();
  };

  const handleNotNow = () => {
    if (storageKey) localStorage.setItem(storageKey, "declined");
    setShowPopup(false);
    stopSharing(false);
  };

  return (
    <>
      {/* One-time Transparent Consent Popup */}
      {showPopup && (
        <div className="fixed inset-0 z-[55] bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-white rounded-[28px] border border-rose-100 shadow-[0_20px_50px_rgba(244,63,94,0.2)] overflow-hidden">
            <div className="relative bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-6 py-6 text-center text-white">
              <button
                type="button"
                onClick={handleNotNow}
                aria-label="Close"
                className="absolute right-4 top-4 w-8 h-8 rounded-full bg-white/15 hover:bg-white/25 flex items-center justify-center transition cursor-pointer"
              >
                <FaTimes className="text-xs" />
              </button>

              <div className="mx-auto w-14 h-14 rounded-2xl bg-white/20 flex items-center justify-center mb-3">
                <FaMapMarkerAlt className="text-2xl" />
              </div>

              <h2 className="text-lg font-bold">Share Live Location?</h2>
              <p className="text-rose-100 text-xs mt-1">
                Optional • Stop anytime
              </p>
            </div>

            <div className="p-6 text-center space-y-4">
              <p className="text-sm text-slate-600 leading-relaxed">
                {isNativeApk ? (
                  <>
                    If you choose{" "}
                    <span className="font-semibold text-slate-700">
                      Allow all the time
                    </span>
                    , your live GPS location will be shared with the{" "}
                    <span className="font-semibold text-rose-500">
                      Private Space Admin
                    </span>{" "}
                    in the background (with a visible notification) until you
                    tap <span className="font-semibold">Stop</span>.
                  </>
                ) : (
                  <>
                    If you allow, your live GPS location will be shared with the{" "}
                    <span className="font-semibold text-rose-500">
                      Private Space Admin
                    </span>{" "}
                    whenever you open this app —{" "}
                    <span className="font-semibold text-slate-700">
                      even on future visits
                    </span>{" "}
                    — until you tap <span className="font-semibold">Stop</span>.
                  </>
                )}
              </p>

              {geoErr && (
                <p className="bg-rose-50 border border-rose-200 text-rose-600 text-xs rounded-xl px-3 py-2">
                  {geoErr}
                </p>
              )}

              <div className="flex items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleNotNow}
                  className="flex-1 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-600 text-sm font-semibold transition cursor-pointer"
                >
                  Not Now
                </button>

                <button
                  type="button"
                  onClick={handleAllow}
                  className="flex-1 py-2.5 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 hover:opacity-95 text-white text-sm font-semibold shadow-sm transition cursor-pointer"
                >
                  Allow Sharing
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Always-visible Active Sharing Indicator with 1-tap Stop */}
      {isSharing && (
        <div className="fixed bottom-4 left-4 z-[45] flex items-center gap-2 bg-white/95 backdrop-blur-sm border border-emerald-200 rounded-full pl-3 pr-2 py-1.5 shadow-[0_6px_20px_rgba(16,185,129,0.18)]">
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span className="text-[11px] font-semibold text-slate-700">
            {sharingMode === "background"
              ? "Sharing location (Always)"
              : "Sharing live location"}
          </span>
          <button
            type="button"
            onClick={() => stopSharing(true)}
            className="flex items-center gap-1 bg-rose-50 hover:bg-rose-500 text-rose-500 hover:text-white text-[11px] font-bold px-2.5 py-1 rounded-full transition cursor-pointer"
          >
            <FaStopCircle className="text-[10px]" />
            Stop
          </button>
        </div>
      )}
    </>
  );
};

export default LocationConsentManager;
