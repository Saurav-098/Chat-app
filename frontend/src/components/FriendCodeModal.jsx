import React, { useState } from "react";
import axios from "axios";
import {
  FaCheck,
  FaCopy,
  FaLock,
  FaSyncAlt,
  FaTimes,
} from "react-icons/fa";
import { serverUrl } from "../main";

const FriendCodeModal = ({
  isOpen,
  onClose,
  friendStatus,
  onRefreshStatus,
  onFriendConnected,
}) => {
  const [codeInput, setCodeInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [regenerating, setRegenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const [err, setErr] = useState("");
  const [msg, setMsg] = useState("");

  if (!isOpen) return null;

  const myCode = friendStatus?.friendCode || "";
  const sentRequests = friendStatus?.sentRequests || [];
  const receivedRequests = friendStatus?.receivedRequests || [];

  const handleCopy = async () => {
    if (!myCode) return;
    try {
      await navigator.clipboard.writeText(myCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setErr("Could not copy code automatically. Please copy it manually.");
    }
  };

  const handleRegenerate = async () => {
    if (
      !window.confirm(
        "Generate a new friend code? Your old code will stop working."
      )
    ) {
      return;
    }

    setErr("");
    setMsg("");
    setRegenerating(true);
    try {
      const result = await axios.post(
        `${serverUrl}/api/user/friends/regenerate-code`,
        {},
        { withCredentials: true }
      );
      setMsg(result.data.message || "New friend code generated!");
      await onRefreshStatus();
    } catch (error) {
      setErr(
        error?.response?.data?.message || "Could not regenerate friend code"
      );
    } finally {
      setRegenerating(false);
    }
  };

  const handleConnect = async (e) => {
    e.preventDefault();
    setErr("");
    setMsg("");

    if (!codeInput.trim()) {
      setErr("Please enter a friend code");
      return;
    }

    setLoading(true);
    try {
      const result = await axios.post(
        `${serverUrl}/api/user/friends/connect`,
        { code: codeInput.trim() },
        { withCredentials: true }
      );
      setMsg(result.data.message);
      setCodeInput("");

      if (result.data.status === "connected" && result.data.friend) {
        onFriendConnected(result.data.friend);
      }
      await onRefreshStatus();
    } catch (error) {
      setErr(error?.response?.data?.message || "Could not connect with code");
    } finally {
      setLoading(false);
    }
  };

  const handleCancelSent = async (targetId) => {
    setErr("");
    setMsg("");
    try {
      await axios.delete(`${serverUrl}/api/user/friends/request/${targetId}`, {
        withCredentials: true,
      });
      await onRefreshStatus();
    } catch (error) {
      setErr(error?.response?.data?.message || "Could not cancel request");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md bg-white rounded-[28px] border border-rose-100 shadow-[0_20px_50px_rgba(244,63,94,0.2)] overflow-hidden max-h-[90vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="bg-gradient-to-br from-rose-500 via-pink-500 to-fuchsia-500 px-5 py-5 flex items-center justify-between text-white">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-white/20 flex items-center justify-center">
              <FaLock className="text-sm" />
            </div>
            <div>
              <h2 className="text-base font-bold leading-tight">
                Add Friend by Code
              </h2>
              <p className="text-[11px] text-rose-100">
                Both users must enter each other&apos;s code
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-8 h-8 rounded-full hover:bg-white/20 flex items-center justify-center transition cursor-pointer"
          >
            <FaTimes />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* My Code */}
          <div className="bg-rose-50/80 border border-rose-100 rounded-2xl p-4">
            <p className="text-[11px] font-bold uppercase tracking-wider text-rose-400 mb-2">
              Your Secret Friend Code
            </p>

            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-xl font-bold tracking-widest text-rose-600 select-all">
                {myCode || "Loading..."}
              </span>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleCopy}
                  disabled={!myCode}
                  className="px-3 py-2 rounded-xl bg-white border border-rose-200 text-rose-500 hover:bg-rose-500 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer disabled:opacity-50"
                >
                  {copied ? <FaCheck /> : <FaCopy />}
                  {copied ? "Copied" : "Copy"}
                </button>

                <button
                  type="button"
                  onClick={handleRegenerate}
                  disabled={regenerating}
                  title="Generate new code"
                  className="p-2 rounded-xl bg-white border border-rose-200 text-slate-400 hover:text-rose-500 hover:border-rose-300 transition cursor-pointer disabled:opacity-50"
                >
                  <FaSyncAlt className={regenerating ? "animate-spin" : ""} />
                </button>
              </div>
            </div>

            <p className="text-[11px] text-slate-500 mt-2">
              Share this code only with people you want to chat with.
            </p>
          </div>

          {/* Enter Other Person's Code */}
          <form onSubmit={handleConnect} className="space-y-3">
            <label
              htmlFor="friend-code-input"
              className="block text-xs font-bold uppercase tracking-wider text-slate-500"
            >
              Enter Friend&apos;s Code
            </label>

            <div className="flex items-center gap-2">
              <input
                id="friend-code-input"
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="SK-7K9M2X"
                maxLength={12}
                className="flex-1 min-w-0 font-mono uppercase tracking-widest bg-rose-50/60 border border-rose-200 rounded-2xl px-4 py-3 text-sm text-slate-800 outline-none placeholder:text-slate-400 placeholder:tracking-normal placeholder:font-sans focus:bg-white focus:border-rose-400 focus:ring-2 focus:ring-rose-100 transition"
              />

              <button
                type="submit"
                disabled={loading}
                className="shrink-0 px-5 py-3 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-500 to-fuchsia-500 text-white text-sm font-semibold shadow-sm hover:opacity-95 active:scale-[0.98] transition cursor-pointer disabled:opacity-60"
              >
                {loading ? "..." : "Connect"}
              </button>
            </div>
          </form>

          {err && (
            <p className="bg-rose-50 border border-rose-200 text-rose-600 text-xs rounded-xl px-3.5 py-2.5">
              {err}
            </p>
          )}

          {msg && (
            <p className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs rounded-xl px-3.5 py-2.5">
              {msg}
            </p>
          )}

          {/* Incoming Requests */}
          {receivedRequests.length > 0 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-rose-500 mb-2">
                Waiting for your code match ({receivedRequests.length})
              </h3>

              <div className="space-y-2">
                {receivedRequests.map((reqUser) => (
                  <div
                    key={reqUser._id}
                    className="flex items-center justify-between gap-2 bg-amber-50/70 border border-amber-200/80 rounded-2xl px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-700 truncate">
                        @{reqUser.username}
                      </p>
                      <p className="text-[11px] text-amber-700">
                        Entered your code — enter their code above to unlock
                        chat!
                      </p>
                    </div>
                    <FaLock className="text-amber-500 shrink-0 text-sm" />
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Sent Requests */}
          {sentRequests.length > 0 && (
            <div>
              <h3 className="text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-2">
                Sent Requests ({sentRequests.length})
              </h3>

              <div className="space-y-2">
                {sentRequests.map((reqUser) => (
                  <div
                    key={reqUser._id}
                    className="flex items-center justify-between gap-2 bg-slate-50 border border-slate-200/80 rounded-2xl px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-700 truncate">
                        @{reqUser.username}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        Waiting for them to enter your code
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleCancelSent(reqUser._id)}
                      className="shrink-0 text-xs font-semibold text-rose-500 hover:text-rose-600 px-2.5 py-1 rounded-lg hover:bg-rose-50 transition cursor-pointer"
                    >
                      Cancel
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default FriendCodeModal;
