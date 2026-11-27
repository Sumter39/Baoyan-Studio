function BoardUIProgressBandLayers({ wind = false }: { wind?: boolean }) {
  return (
    <span className="absolute inset-0">
      {wind ? (
        <svg
          viewBox="0 0 160 22"
          preserveAspectRatio="none"
          className="absolute -inset-y-2 left-0 h-[calc(100%+16px)] w-full fill-current opacity-30 blur-[3px] [mask-image:linear-gradient(to_right,transparent,#000_70%)]"
        >
          {/* 外缘从亮头向后上拱，只有柔光形成弧线，实心亮头仍与轨道同高。 */}
          <path d="M160 11 C147 11 140 5 121 3 C92 -1 62 6 0 4 C59 10 92 9 121 12 C140 15 150 13 160 11Z" />
        </svg>
      ) : (
        <span className="absolute -inset-y-[5px] right-[10px] left-0 rounded-full bg-linear-to-r from-transparent to-current opacity-30 blur-[5px]" />
      )}
      <span className="absolute -inset-y-[1.5px] right-[4px] left-[25%] rounded-full bg-linear-to-r from-transparent to-current opacity-60 blur-[2px]" />
      <span className="absolute inset-y-0 right-0 left-[35%] rounded-full bg-linear-to-r from-transparent to-current" />
    </span>
  );
}

export function BoardUIProgressSweep() {
  return (
    <span
      aria-hidden
      className="absolute inset-y-0 left-0 w-2/5 animate-[bui-progress-sweep_1.6s_cubic-bezier(0.65,0,0.35,1)_infinite] motion-reduce:[animation-duration:4s]"
    >
      <BoardUIProgressBandLayers />
    </span>
  );
}

export function BoardUIProgressBand({ progress, transition = false }: { progress: number; transition?: boolean }) {
  return (
    <span
      aria-hidden
      className={`absolute inset-y-0 left-0 w-2/5 ${transition ? "transition-[left] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none" : ""}`}
      style={{ left: `${progress - 40}%` }}
    >
      <BoardUIProgressBandLayers wind />
    </span>
  );
}
