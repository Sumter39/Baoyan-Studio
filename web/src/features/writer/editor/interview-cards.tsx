"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useState } from "react";
import { Mic, X } from "lucide-react";
import { Dropdown } from "@/components/ui/dropdown";
import { INTERVIEW_DURATIONS, INTERVIEW_LANGS, INTERVIEW_SPEED_RANGE, clampInterviewSpeed } from "@/lib/writer";
import { cn } from "@/lib/utils";

/** 语速实测朗读文本：口语化短段（中文约 30 秒读完），与用户内容无关的示例文，结果按实读时长折算字/词每分钟 */
const CALIB_PASSAGES: Record<"中文" | "英文", string> = {
  中文: "秋天的午后，阳光透过窗洒在桌面上。我把杯子续满热水，翻开一本搁置许久的小书，读到喜欢的地方就停下来想一想。窗外偶尔有鸟飞过，楼下传来孩子们的笑闹声。这样的时刻不常有，却总让人安心：日子不紧不慢，该来的都会来，把手边的事一件件做好就好。",
  英文: "Every morning I take a short walk before work. The streets are quiet, the air is cool, and the same shopkeeper waves as I pass by. Small routines like this keep a day steady. When work gets busy, I still pause for lunch by the window, watch the traffic move, and let my mind rest for a few minutes. It is a simple habit, but it makes the afternoon easier.",
};

const calibCount = (text: string, en: boolean) => (en ? text.trim().split(/\s+/).length : text.length);
const calibClock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

/** 校准面板：占讲稿设置卡的格位（单卡双区，与兄弟卡同框样式）——左区朗读文本，右区控制（波形计时/按钮/结果）；
 *  测完「采用」经 DocPane 走既有钳制与 ls 链路写回语速框 */
export function CalibrationCard({
  language,
  onExit,
  onAdopt,
}: {
  language: string;
  onExit: () => void;
  onAdopt: (v: number) => void;
}) {
  const isEn = language === "英文";
  const passage = CALIB_PASSAGES[isEn ? "英文" : "中文"];
  const [calib, setCalib] = useState<"ready" | "run" | "done">("ready");
  const [elapsed, setElapsed] = useState(0);
  /** 停止时读得太快/太慢（原始值超出可折算范围）的提示，开始下一次实测时清除 */
  const [hint, setHint] = useState<string | null>(null);
  useEffect(() => {
    if (calib !== "run") return;
    const t = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(t);
  }, [calib]);
  const measured = clampInterviewSpeed((calibCount(passage, isEn) / Math.max(elapsed, 1)) * 60);
  /** 不顶格的最短读秒：段长 ÷ 上限语速（结果再快也不能假过 600 那条线） */
  const minSec = Math.ceil((calibCount(passage, isEn) * 60) / INTERVIEW_SPEED_RANGE.max);

  /** 停止：原始值超出 60~600 不作结果（静默钳制会让不同短读都显示 600），回 ready 给提示作废；
   *  时间不归零，留在表上让用户看到刚才读了多久 */
  const stop = () => {
    const raw = (calibCount(passage, isEn) / Math.max(elapsed, 1)) * 60;
    if (raw > INTERVIEW_SPEED_RANGE.max || raw < INTERVIEW_SPEED_RANGE.min) {
      setCalib("ready");
      setHint(raw > INTERVIEW_SPEED_RANGE.max ? `时间太短，整段至少读 ${minSec} 秒` : "时间太长，重读一遍");
      return;
    }
    setCalib("done");
  };
  const start = () => {
    setElapsed(0);
    setHint(null);
    setCalib("run");
  };

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-xl border border-border-subtle bg-white">
      {/* 左区：朗读文本（英文段长，卡位装不下时区内滚动） */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-3 py-2">
        <div className="flex shrink-0 items-center px-0.5 pb-1">
          <span className="text-[11px] text-neutral-400">朗读文本</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="my-auto max-h-full w-full overflow-y-auto text-[12.5px] leading-[2] text-neutral-600">
            {passage}
          </p>
        </div>
      </div>
      {/* 右区：控制（宽度取 162 让内容盒 145×0.8=116 为整数，避免分数宽 flex 分配的 ±1px 抖动） */}
      <div className="flex flex-none flex-col border-l border-border-subtle px-2 py-2" style={{ width: 162 }}>
        <div className="flex shrink-0 items-center justify-between px-1.5 pt-1">
          <span className="text-[11px] text-neutral-400">语速实测</span>
          <Tip label="退出实测">
            <button
              type="button"
              onClick={onExit}
              className="flex size-[18px] items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-content-default"
            >
              <X size={12} strokeWidth={1.8} />
            </button>
          </Tip>
        </div>
        {calib === "done" ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-1.5">
              <div className="text-[30px] font-semibold leading-none tabular-nums text-content-emphasis">
                {measured}
              </div>
              <div className="text-[11px] text-neutral-400">{isEn ? "词/分钟" : "字/分钟"}</div>
            </div>
            <div className="mx-auto mt-3 flex w-4/5 shrink-0 gap-2 pb-1">
              <button
                type="button"
                onClick={() => onAdopt(measured)}
                className="h-9 min-w-0 flex-1 rounded-lg bg-neutral-800 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700"
              >
                采用
              </button>
              <button
                type="button"
                onClick={() => {
                  setElapsed(0);
                  setCalib("ready");
                }}
                className="h-9 min-w-0 flex-1 rounded-lg bg-white text-[13px] text-neutral-600 ring-1 ring-inset ring-border-subtle transition-colors hover:bg-neutral-50"
              >
                重测
              </button>
            </div>
          </>
        ) : (
          <>
            {/* V1 语音输入隐喻：5 根错峰跳动条（纯装饰，不读音频）；关键帧随组件内嵌 */}
            <style>{`@keyframes vf-bounce { 0%, 100% { transform: scaleY(0.4); } 50% { transform: scaleY(1); } }
              .vf-bar { animation: vf-bounce 1.1s ease-in-out infinite; transform-origin: center; }`}</style>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 py-3">
              {calib === "run" ? (
                <span className="flex h-4 items-center gap-[2.5px]">
                  {[6, 12, 16, 9, 13].map((h, i) => (
                    <i
                      key={i}
                      className="vf-bar block w-[3px] rounded-[2px] bg-red-500"
                      style={{ height: h, animationDelay: `${(i * 0.18).toFixed(2)}s` }}
                    />
                  ))}
                </span>
              ) : null}
              <span className="text-[26px] font-semibold leading-none tracking-wider tabular-nums text-content-emphasis">
                {calibClock(elapsed)}
              </span>
              {hint && calib === "ready" ? <span className="text-[11px] leading-snug text-red-500">{hint}</span> : null}
            </div>
            <button
              type="button"
              onClick={calib === "run" ? stop : start}
              style={{ borderWidth: 2 }}
              className={cn(
                "mx-auto mb-1 flex h-[38px] w-4/5 shrink-0 items-center justify-center gap-2 rounded-full border text-[13.5px] font-semibold transition-colors",
                calib === "run"
                  ? "border-red-500 bg-white text-red-600 hover:bg-red-50"
                  : "border-neutral-900 bg-neutral-900 text-white hover:bg-neutral-700",
              )}
            >
              {calib === "run" ? (
                <>
                  <span className="size-2 rounded-full bg-red-500" />
                  停止
                </>
              ) : (
                "开始"
              )}
            </button>
          </>
        )}
      </div>
    </div>
  );
}

/** 面试场景·讲稿设置卡（占荣誉奖项卡的格位）：时长/语言/语速三行，语速可改（按语言各存一份），
 *  篇幅 = 时长 × 语速，在生成时作为默认篇幅下发（不在卡面显示）。「语速实测」整卡切换成校准界面，测完写回语速框 */
export function InterviewSettingsCard({
  duration,
  pickDuration,
  language,
  pickLanguage,
  speed,
  pickSpeed,
  onBeginCalib,
}: {
  duration: string;
  pickDuration: (v: string) => void;
  language: string;
  pickLanguage: (v: string) => void;
  speed: number;
  pickSpeed: (lang: "中文" | "英文", v: number) => void;
  onBeginCalib: () => void;
}) {
  // 语速输入走本地草稿：blur/回车才钳制提交，打字途中不被钳制跳值。
  // 外部 speed 变化时直接派生显示值，下一次输入再绑定到新值，不靠 effect 回写 state。
  const [draft, setDraft] = useState({ source: speed, text: String(speed) });
  const speedDraft = draft.source === speed ? draft.text : String(speed);
  const commitSpeed = () => {
    const n = Number.parseInt(speedDraft, 10);
    const next = Number.isFinite(n) ? clampInterviewSpeed(n) : speed;
    setDraft({ source: speed, text: String(next) });
    if (next !== speed) pickSpeed(language as "中文" | "英文", next);
  };

  const isEn = language === "英文";

  return (
    <div className="flex h-full flex-col rounded-xl border border-border-subtle bg-white px-2 py-2">
      <div className="flex shrink-0 items-center justify-between px-1.5 pb-1">
        <span className="text-[11px] text-neutral-400">讲稿设置</span>
      </div>
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-2.5 px-1.5">
        {/* 行内标签三行：卡常只有 ~200px 宽，标签在上会竖排放不下、三列横排会截字 */}
        <div className="flex items-center gap-2">
          <span className="w-7 shrink-0 text-[11px] leading-none text-neutral-400">时长</span>
          <Dropdown value={duration} onChange={pickDuration} options={[...INTERVIEW_DURATIONS]} placeholder="时长" />
        </div>
        <div className="flex items-center gap-2">
          <span className="w-7 shrink-0 text-[11px] leading-none text-neutral-400">语言</span>
          <Dropdown value={language} onChange={pickLanguage} options={[...INTERVIEW_LANGS]} placeholder="语言" />
        </div>
        <div className="flex items-center gap-2">
          <span className="w-7 shrink-0 text-[11px] leading-none text-neutral-400">语速</span>
          <div className="flex h-9 min-w-0 flex-1 items-center gap-1 rounded-md border border-border-subtle bg-white px-1.5">
            <input
              value={speedDraft}
              inputMode="numeric"
              onChange={(e) => setDraft({ source: speed, text: e.target.value.replace(/\D/g, "").slice(0, 4) })}
              onBlur={commitSpeed}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-content-default outline-none"
            />
            <span className="shrink-0 text-[11px] text-neutral-400">{isEn ? "词/分" : "字/分"}</span>
          </div>
          <Tip label="语速实测：读一段固定文本，按停后折算语速">
            <button
              type="button"
              onClick={onBeginCalib}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-white text-content-default transition-colors hover:bg-neutral-50"
            >
              <Mic size={14} strokeWidth={1.8} />
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
}
