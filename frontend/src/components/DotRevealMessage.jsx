import React, { useEffect, useRef } from "react";
import { useSelector } from "react-redux";
import dp from "../assets/dp.png";

function DotRevealMessage({ time, onReveal }) {
  const scroll = useRef(null);
  const { selectedUser } = useSelector((state) => state.user);
  const clickedRef = useRef(false);

  useEffect(() => {
    scroll.current?.scrollIntoView({ behavior: "smooth" });
  }, []);

  const handleClick = () => {
    if (clickedRef.current) return;
    clickedRef.current = true;
    Promise.resolve(onReveal?.()).catch(() => {
      clickedRef.current = false;
    });
  };

  return (
    <div
      ref={scroll}
      className="flex justify-start items-end gap-1.5 sm:gap-2 px-2 sm:px-3 md:px-4"
    >
      <img
        src={selectedUser?.image || dp}
        alt="profile"
        className="w-7 h-7 sm:w-8 sm:h-8 md:w-9 md:h-9 rounded-full object-cover shrink-0 mb-0.5 ring-2 ring-white shadow-sm"
      />

      <button
        type="button"
        onClick={handleClick}
        title="Click to open (auto-deletes in 30s)"
        className="group bg-white hover:bg-rose-50 border border-rose-200 hover:border-rose-400 rounded-[20px] rounded-bl-[6px] px-5 py-2.5 shadow-sm hover:shadow-md transition-all active:scale-95 cursor-pointer flex items-center gap-3"
      >
        <span className="relative flex items-center justify-center w-6 h-6">
          <span className="absolute inset-0 rounded-full bg-rose-400/30 animate-ping" />
          <span className="relative text-2xl font-black leading-none text-rose-500">
            .
          </span>
        </span>

        <span className="text-[11px] font-medium text-slate-400 group-hover:text-rose-500 transition">
          Tap to open
        </span>

        {time && (
          <span className="text-[9px] text-slate-300 ml-1">{time}</span>
        )}
      </button>
    </div>
  );
}

export default DotRevealMessage;
