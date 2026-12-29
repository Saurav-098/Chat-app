import React, { useEffect, useState } from "react";
import { FaDownload, FaSyncAlt, FaTimes } from "react-icons/fa";
import { serverUrl } from "../main";

function getOtaBridge() {
  return typeof window !== "undefined" ? window.PrivateSpaceOta : null;
}

const OtaUpdateManager = () => {
  const [webUpdate, setWebUpdate] = useState(null); // { version }
  const [apkUpdate, setApkUpdate] = useState(null); // { version, apkUrl }
  const [installingApk, setInstallingApk] = useState(false);

  useEffect(() => {
    const ota = getOtaBridge();
    if (!ota?.checkForUpdate) return;

    const triggerCheck = () => {
      try {
        ota.checkForUpdate(serverUrl);
      } catch {
        // Ignore bridge errors safely
      }
    };

    const timer = setTimeout(triggerCheck, 2500);
    window.addEventListener("online", triggerCheck);

    const onOtaReady = (e) => {
      setWebUpdate(e?.detail || { version: Date.now() });
    };

    const onApkUpdate = (e) => {
      if (e?.detail?.apkUrl) {
        setApkUpdate(e.detail);
      }
    };

    const onApkError = () => {
      setInstallingApk(false);
    };

    window.addEventListener("ps-ota-ready", onOtaReady);
    window.addEventListener("ps-apk-update", onApkUpdate);
    window.addEventListener("ps-apk-error", onApkError);

    return () => {
      clearTimeout(timer);
      window.removeEventListener("online", triggerCheck);
      window.removeEventListener("ps-ota-ready", onOtaReady);
      window.removeEventListener("ps-apk-update", onApkUpdate);
      window.removeEventListener("ps-apk-error", onApkError);
    };
  }, []);

  if (!webUpdate && !apkUpdate) return null;

  return (
    <div className="fixed top-3 left-1/2 -translate-x-1/2 z-[90] w-[calc(100vw-24px)] max-w-sm">
      {webUpdate && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-xl border border-rose-400/40 flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-rose-500 flex items-center justify-center shrink-0">
            <FaSyncAlt className="text-xs" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold">New Feature Update Ready</p>
            <p className="text-[11px] text-slate-300 truncate">
              Tap to apply update without reinstalling APK
            </p>
          </div>
          <button
            type="button"
            onClick={() => getOtaBridge()?.applyUpdate?.()}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold cursor-pointer transition"
          >
            Update
          </button>
          <button
            type="button"
            onClick={() => setWebUpdate(null)}
            aria-label="Later"
            className="shrink-0 text-slate-400 hover:text-white p-1 cursor-pointer"
          >
            <FaTimes className="text-xs" />
          </button>
        </div>
      )}

      {!webUpdate && apkUpdate && (
        <div className="bg-slate-900 text-white rounded-2xl px-4 py-3 shadow-xl border border-rose-400/40 flex items-center gap-3">
          <div className="w-8 h-8 rounded-xl bg-rose-500 flex items-center justify-center shrink-0">
            <FaDownload className="text-xs" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold">System Update Available</p>
            <p className="text-[11px] text-slate-300 truncate">
              {installingApk
                ? "Downloading update inside app..."
                : "Native app upgrade ready to install"}
            </p>
          </div>
          <button
            type="button"
            disabled={installingApk}
            onClick={() => {
              setInstallingApk(true);
              getOtaBridge()?.installApk?.(apkUpdate.apkUrl);
            }}
            className="shrink-0 px-3 py-1.5 rounded-xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-semibold cursor-pointer transition disabled:opacity-60"
          >
            {installingApk ? "..." : "Install"}
          </button>
          <button
            type="button"
            onClick={() => setApkUpdate(null)}
            aria-label="Dismiss"
            className="shrink-0 text-slate-400 hover:text-white p-1 cursor-pointer"
          >
            <FaTimes className="text-xs" />
          </button>
        </div>
      )}
    </div>
  );
};

export default OtaUpdateManager;
