"use client";

import type { SallyState } from "@/types/sally";

interface SallyCoreProps {
  state: SallyState;
  audioLevel: number;
  onClick: () => void;
}

const STATE_LABEL: Record<SallyState, string> = {
  idle: "CORE STANDBY",
  listening: "LISTENING TO BOSS",
  thinking: "NEURAL PROCESSING",
  speaking: "SALLY TRANSMITTING",
};

export function SallyCore({ state, audioLevel, onClick }: SallyCoreProps) {
  const boost = state === "listening" || state === "speaking" ? audioLevel : 0;
  const dynamicScale =
    state === "speaking"
      ? 1 + boost * 0.24
      : state === "listening"
        ? 1 + boost * 0.18
        : state === "thinking"
          ? 1.04
          : 1;

  const glowIntensity =
    state === "speaking"
      ? 0.65 + boost * 0.35
      : state === "listening"
        ? 0.45 + boost * 0.4
        : state === "thinking"
          ? 0.5
          : 0.32;

  const barCount = 24;

  return (
    <div className="relative flex flex-col items-center justify-center select-none py-4">
      {/* Ambient Radial Aura */}
      <div
        className="pointer-events-none absolute w-72 h-72 sm:w-88 sm:h-88 rounded-full transition-all duration-300 blur-3xl"
        style={{
          background:
            state === "listening"
              ? `radial-gradient(circle, rgba(0,229,255,${0.2 + boost * 0.3}) 0%, rgba(255,48,70,${glowIntensity * 0.55}) 45%, transparent 72%)`
              : `radial-gradient(circle, rgba(255,48,70,${glowIntensity}) 0%, rgba(0,229,255,0.08) 55%, transparent 75%)`,
          transform: `scale(${1 + boost * 0.25})`,
        }}
      />

      {/* Interactive Core Button */}
      <button
        type="button"
        onClick={onClick}
        aria-label={
          state === "listening"
            ? "Stop listening"
            : state === "speaking"
              ? "Interrupt SALLY speech"
              : "Activate SALLY voice"
        }
        className="relative w-52 h-52 sm:w-64 sm:h-64 rounded-full flex items-center justify-center cursor-pointer group focus:outline-none"
      >
        {/* Expanding Ripple Rings when Listening or Speaking */}
        {(state === "listening" || state === "speaking") && (
          <>
            <span
              className={`absolute inset-0 rounded-full border ${
                state === "listening" ? "border-[#00e5ff]/55" : "border-[#ff3046]/65"
              } animate-sally-ripple`}
            />
            <span
              className={`absolute inset-2 rounded-full border ${
                state === "listening" ? "border-[#ff3046]/45" : "border-[#00e5ff]/40"
              } animate-sally-ripple`}
              style={{ animationDelay: "0.75s" }}
            />
          </>
        )}

        {/* Outer Cyan Telemetry Ring */}
        <div
          className={`absolute inset-1 rounded-full border border-dashed transition-colors duration-300 ${
            state === "thinking"
              ? "animate-sally-spin-fast border-[#00e5ff]/75"
              : state === "listening"
                ? "animate-sally-spin border-[#00e5ff]/60"
                : "animate-sally-spin border-[#00e5ff]/30"
          }`}
        />

        {/* Secondary Crimson Segmented Ring */}
        <div
          className="absolute inset-4 rounded-full border-2 border-transparent border-t-[#ff3046]/80 border-b-[#ff3046]/45 animate-sally-spin-reverse"
        />

        {/* Radial Voice Activity Bars */}
        <div className="absolute inset-0 pointer-events-none">
          {Array.from({ length: barCount }).map((_, idx) => {
            const angle = (idx / barCount) * 360;
            const wave =
              state === "idle"
                ? 6
                : state === "thinking"
                  ? 10 + ((idx % 3) * 4)
                  : 8 + Math.round(boost * 24 * (0.45 + ((idx * 7) % 10) / 15));
            const color =
              state === "listening" && idx % 2 === 0 ? "#00e5ff" : "#ff3046";
            return (
              <span
                key={idx}
                className="absolute left-1/2 top-1/2 w-[2px] rounded-full origin-bottom transition-all duration-75"
                style={{
                  height: `${wave}px`,
                  backgroundColor: color,
                  opacity: state === "idle" ? 0.32 : 0.85,
                  transform: `translate(-50%, -100%) rotate(${angle}deg) translateY(-86px)`,
                }}
              />
            );
          })}
        </div>

        {/* Central Glowing Crimson Core Sphere */}
        <div
          className={`relative w-32 h-32 sm:w-36 sm:h-36 rounded-full flex flex-col items-center justify-center transition-transform duration-150 ${
            state === "idle" ? "animate-sally-breathe" : ""
          }`}
          style={{
            transform: `scale(${dynamicScale})`,
            background:
              "radial-gradient(circle at 38% 35%, #ff8a98 0%, #ff3046 42%, #7a0918 82%, #240207 100%)",
            boxShadow: `0 0 ${28 + boost * 38}px rgba(255,48,70,${glowIntensity}), inset 0 0 24px rgba(255,255,255,0.28)`,
          }}
        >
          <div className="absolute inset-2 rounded-full border border-white/25" />
          <span className="font-display text-sm sm:text-base font-bold tracking-[0.26em] text-white drop-shadow">
            SALLY
          </span>
          <span className="font-mono text-[9px] tracking-[0.18em] text-white/80 mt-1 uppercase">
            {state}
          </span>
        </div>
      </button>

      {/* Telemetry Status Pill */}
      <div className="mt-3 flex items-center gap-2 px-3.5 py-1 rounded-full glass-panel">
        <span
          className={`w-2 h-2 rounded-full ${
            state === "listening"
              ? "bg-[#00e5ff] animate-ping"
              : state === "speaking"
                ? "bg-[#ff3046] animate-pulse"
                : state === "thinking"
                  ? "bg-amber-400 animate-pulse"
                  : "bg-[#ff3046]/80"
          }`}
        />
        <span className="font-mono text-[11px] tracking-[0.2em] text-zinc-300">
          {STATE_LABEL[state]}
        </span>
      </div>
    </div>
  );
}

