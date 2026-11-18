"use client";

import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronLeft, Copy, Download, Mic, Pencil, Save, Send, X } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FactLock } from "@/features/writer/statement-fact-lock";
import { RichText } from "@/components/rich-text";
import { RichToolbar, useFormatToolbar } from "@/components/rich-toolbar";
import { copyRichDoc, docPlain, docWords, toDocHtml, trimPartialTag } from "@/lib/doc-html";
import { downloadHtmlAsDocx } from "@/features/writer/docx-export";
import { Body } from "@/components/mail-body";
import { Dropdown } from "@/components/ui/dropdown";
import {
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  INTERVIEW_SPEED_RANGE,
  clampInterviewSpeed,
  interviewDurationLabel,
  type MailPreview,
  type StatementAward,
  type StatementExp,
} from "@/lib/statement";
import { cn } from "@/lib/utils";


/** 行内时间戳（列表行与右栏共用） */
const mailTime = (sentAt: string) =>
  new Date(sentAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 未勾选提示行（三卡共用口径：告诉用户当前素材范围对生成的影响） */
function CardHint({ text }: { text: string }) {
  return (
    <p className="shrink-0 px-1.5 pb-1 pt-1 text-[10.5px] leading-relaxed text-neutral-400">
      {text}
    </p>
  );
}

/** 勾选核对卡：往来邮件 / 经历素材 / 荣誉奖项三卡同款交互：点行向下展开详情（再点同行收起；行点击与勾选框互不干扰） */
function CheckCard({
  label,
  countText,
  emptyText,
  hint,
  rows,
  onToggle,
}: {
  label: string;
  countText: string;
  /** rows 为空时的空态文案 */
  emptyText?: string;
  /** 未勾选时的底部提示（由调用方按勾选数决定是否传） */
  hint?: ReactNode;
  rows: {
    id: number;
    checked: boolean;
    /** 行首小标签（收/我、经历类型、荣誉级别），可省 */
    pill?: { text: string; active?: boolean };
    /** 主文字：截断展示 */
    primary: string;
    /** 右侧次要信息（时间） */
    meta?: string;
    detail: ReactNode;
  }[];
  onToggle: (id: number) => void;
}) {
  /** 向下展开的行（一次一行） */
  const [openId, setOpenId] = useState<number | null>(null);

  return (
    <div className="flex h-full flex-col rounded-xl border border-border-subtle bg-white px-2 py-2">
      <div className="flex shrink-0 items-center justify-between px-1.5 pb-1">
        <span className="text-[11px] text-neutral-400">{label}</span>
        <span className="text-[10px] tabular-nums text-neutral-300">{countText}</span>
      </div>
      <div className="min-h-0 flex-1">
        {rows.length === 0 ? (
          emptyText ? (
            <p className="px-1.5 py-2 text-[11px] leading-relaxed text-neutral-400">{emptyText}</p>
          ) : null
        ) : (
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="flex flex-col gap-0.5">
                {rows.map((r, ri) => {
                  const open = openId === r.id;
                  return (
                    // key 用行序号：经历/荣誉合并列表的 id 来自两张表，可能撞号
                    <div key={ri} className="rounded-lg text-[12px] text-content-default">
                      <div
                        onClick={() => setOpenId(open ? null : r.id)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 transition-colors hover:bg-neutral-50",
                          open && "bg-neutral-50",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={r.checked}
                          onChange={() => onToggle(r.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="size-3.5 shrink-0 accent-neutral-900"
                        />
                        {r.pill ? (
                          <span
                            className={cn(
                              "shrink-0 rounded px-1 py-px text-[10px] font-medium",
                              r.pill.active ? "bg-blue-50 text-blue-600" : "bg-neutral-200/70 text-neutral-600",
                            )}
                          >
                            {r.pill.text}
                          </span>
                        ) : null}
                        <span className="min-w-0 flex-1 truncate leading-snug">{r.primary}</span>
                        {r.meta ? (
                          <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{r.meta}</span>
                        ) : null}
                      </div>
                      {open ? (
                        <div className="mx-1.5 mb-1 max-h-44 overflow-y-auto rounded-md bg-neutral-50 px-2 py-1">{r.detail}</div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </div>
            {hint}
          </div>
        )}
      </div>
    </div>
  );
}

/** 回复场景·往来邮件勾选卡：勾选 = 注入给 AI 的往来记录（生成时服务端按勾选装配）。
 *  点行从卡内右侧换出详情（列表收窄让位）：极简，只展示邮件内容（主题 + Body 双管线，引用条同款） */
function MailCheckCard({
  mails,
  mailIds,
  onToggle,
  advisorName,
}: {
  mails: MailPreview[];
  mailIds: number[];
  onToggle: (id: number) => void;
  advisorName?: string;
}) {
  /** 右侧展开的行（一次一行；行点击与勾选框互不干扰） */
  const [openId, setOpenId] = useState<number | null>(null);
  // 详情卡过渡：挂载晚于 openId 卸载（收起动画期间保持内容），flex-grow 0↔1.4 插值带动列表平滑收窄/回弹
  const [shownId, setShownId] = useState<number | null>(null);
  const [revealed, setRevealed] = useState(false);
  const closeTimer = useRef(0);
  useEffect(() => {
    window.clearTimeout(closeTimer.current);
    if (openId != null) {
      setShownId(openId);
      // 双 rAF：先让 flex-0/opacity-0 的首帧真正上屏再翻 revealed——单 rAF 会在首帧绘制前就到终态，transition 被跳过
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => setRevealed(true));
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }
    if (shownId !== null) {
      setRevealed(false);
      closeTimer.current = window.setTimeout(() => setShownId(null), 220);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);
  useEffect(() => () => window.clearTimeout(closeTimer.current), []);
  const shown = mails.find((m) => m.id === shownId) ?? null;
  const out = shown?.direction !== "in";
  const peer = advisorName ?? "老师";

  return (
    <div className="flex h-full flex-col rounded-xl border border-border-subtle bg-white px-2 py-2">
      <div className="flex shrink-0 items-center justify-between px-1.5 pb-1">
        <span className="text-[11px] text-neutral-400">往来邮件</span>
        <span className="text-[10px] tabular-nums text-neutral-300">
          {mailIds.length}/{mails.length}
        </span>
      </div>
      <div className="min-h-0 flex-1">
        {mails.length === 0 ? (
          <p className="px-1.5 py-2 text-[11px] leading-relaxed text-neutral-400">
            {advisorName ? `与${advisorName}暂无往来邮件` : "先选择目标导师"}
          </p>
        ) : (
          <div className="flex h-full min-h-0 gap-1">
            <div className="flex min-h-0 min-w-0 flex-col flex-[1_1_0%]">
              <div className="min-h-0 flex-1 overflow-y-auto">
                <div className="flex flex-col gap-0.5">
                  {mails.map((m) => {
                    const open = openId === m.id;
                    return (
                      <div
                        key={m.id}
                        onClick={() => setOpenId(open ? null : m.id)}
                        className={cn(
                          "flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-[12px] text-content-default transition-colors",
                          open ? "bg-blue-50 hover:bg-blue-100" : "hover:bg-neutral-50",
                        )}
                      >
                        <input
                          type="checkbox"
                          checked={mailIds.includes(m.id)}
                          onChange={() => onToggle(m.id)}
                          onClick={(e) => e.stopPropagation()}
                          className="size-3.5 shrink-0 accent-neutral-900"
                        />
                        <span
                          className={cn(
                            "shrink-0 rounded px-1 py-px text-[10px] font-medium",
                            m.direction === "in" ? (open ? "bg-white text-blue-600" : "bg-blue-50 text-blue-600") : "bg-neutral-200/70 text-neutral-600",
                          )}
                        >
                          {m.direction === "in" ? (advisorName ? advisorName.slice(0, 1) : "老师") : "我"}
                        </span>
                        <span
                          className={cn(
                            "min-w-0 flex-1 truncate leading-snug",
                            open && "font-medium text-blue-700",
                          )}
                        >
                          {m.subject || "（无主题）"}
                        </span>
                        <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{mailTime(m.sentAt)}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
              {mailIds.length === 0 ? <CardHint text="未勾选往来信：生成时 AI 会先向你确认要回复的内容" /> : null}
            </div>
            {shown ? (
              // 右侧换出详情：白框（描边+轻阴影）让换出有边界；外层 flex 约束内层高度，内容超高时内层自滚；
              // 外层宽度 flex-grow 插值（200ms 横向揭示），内层内容独立淡入（150ms 先行完成）
              <div
                className={cn(
                  "flex min-h-0 min-w-0 overflow-hidden rounded-lg border border-border-subtle bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-[flex-grow] duration-200 ease-out",
                  revealed ? "flex-[1.4_1_0%]" : "flex-[0_1_0%]",
                )}
              >
                <div
                  className={cn(
                    "relative flex min-h-0 min-w-[280px] flex-col overflow-y-auto px-2 py-1.5 transition-opacity duration-150",
                    revealed ? "opacity-100" : "opacity-0",
                  )}
                >
                  <button
                    type="button"
                    onClick={() => setOpenId(null)}
                    title="收起"
                    className="absolute right-1.5 top-1.5 z-10 flex size-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-black/5 hover:text-neutral-700"
                  >
                    <X size={12} />
                  </button>
                  {/* 邮件内容格式：主题 + Body 双管线（正文排版/引用条/展开全文与导师往来信同源） */}
                  {shown.subject ? (
                    <div className="mb-1 pr-7 text-[11px] font-medium leading-snug text-content-muted">
                      {shown.subject}
                    </div>
                  ) : null}
                  <Body
                    text={shown.body}
                    html={shown.html?.trim() ? shown.html : undefined}
                    out={out}
                    quoteName={out ? peer : "我"}
                  />
                </div>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/** 经历详情：时间/描述/对应奖励（分栏右栏与窄卡行下共用） */
function ExpDetail({ exp }: { exp: StatementExp }) {
  return (
    <div className="space-y-1 text-[11px] leading-snug text-neutral-600">
      {exp.period ? (
        <p>
          <span className="text-neutral-400">时间：</span>
          {/* 库内存储用「 - 」分隔（经历编辑器按它拆两端），展示统一换「 ~ 」；
              横杠前必须有空白才匹配，保护「2025-10」这类日期内连字符 */}
          {exp.period.replace(/\s+-\s*/, " ~ ")}
        </p>
      ) : null}
      {exp.description ? <p className="whitespace-pre-wrap">{exp.description}</p> : null}
      {exp.evidence ? (
        <p className="whitespace-pre-wrap">
          <span className="text-neutral-400">对应奖励：</span>
          {exp.evidence}
        </p>
      ) : null}
      {!exp.description && !exp.evidence ? <p className="text-neutral-400">（无详情）</p> : null}
    </div>
  );
}

/** 荣誉详情：颁发单位/时间/级别/等级——奖项名称只在行标题，详情里不重复 */
function AwardDetail({ award }: { award: StatementAward }) {
  return (
    <div className="space-y-1 text-[11px] leading-snug text-neutral-600">
      {award.org ? (
        <p>
          <span className="text-neutral-400">颁发单位：</span>
          {award.org}
        </p>
      ) : null}
      {award.date ? (
        <p>
          <span className="text-neutral-400">时间：</span>
          {award.date}
        </p>
      ) : null}
      {award.level ? (
        <p>
          <span className="text-neutral-400">级别：</span>
          {award.level}
        </p>
      ) : null}
      {award.grade ? (
        <p>
          <span className="text-neutral-400">等级：</span>
          {award.grade}
        </p>
      ) : null}
    </div>
  );
}

/** 语速实测朗读文本：口语化短段（中文约 30 秒读完），与用户内容无关的示例文，结果按实读时长折算字/词每分钟 */
const CALIB_PASSAGES: Record<"中文" | "英文", string> = {
  中文: "秋天的午后，阳光透过窗洒在桌面上。我把杯子续满热水，翻开一本搁置许久的小书，读到喜欢的地方就停下来想一想。窗外偶尔有鸟飞过，楼下传来孩子们的笑闹声。这样的时刻不常有，却总让人安心：日子不紧不慢，该来的都会来，把手边的事一件件做好就好。",
  英文: "Every morning I take a short walk before work. The streets are quiet, the air is cool, and the same shopkeeper waves as I pass by. Small routines like this keep a day steady. When work gets busy, I still pause for lunch by the window, watch the traffic move, and let my mind rest for a few minutes. It is a simple habit, but it makes the afternoon easier.",
};

const calibCount = (text: string, en: boolean) =>
  en ? text.trim().split(/\s+/).length : text.length;
const calibClock = (sec: number) =>
  `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

/** 校准面板：占讲稿设置卡的格位（单卡双区，与兄弟卡同框样式）——左区朗读文本，右区控制（波形计时/按钮/结果）；
 *  测完「采用」经 DocPane 走既有钳制与 ls 链路写回语速框 */
function CalibrationCard({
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
  const start = () => { setElapsed(0); setHint(null); setCalib("run"); };

  return (
    <div className="flex h-full min-h-0 overflow-hidden rounded-xl border border-border-subtle bg-white">
      {/* 左区：朗读文本（英文段长，卡位装不下时区内滚动） */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-3 py-2">
        <div className="flex shrink-0 items-center px-0.5 pb-1">
          <span className="text-[11px] text-neutral-400">朗读文本</span>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">
          <p className="my-auto max-h-full w-full overflow-y-auto text-[12.5px] leading-[2] text-neutral-600">{passage}</p>
        </div>
      </div>
      {/* 右区：控制（宽度取 162 让内容盒 145×0.8=116 为整数，避免分数宽 flex 分配的 ±1px 抖动） */}
      <div className="flex flex-none flex-col border-l border-border-subtle px-2 py-2" style={{ width: 162 }}>
        <div className="flex shrink-0 items-center justify-between px-1.5 pt-1">
          <span className="text-[11px] text-neutral-400">语速实测</span>
          <button
            type="button"
            title="退出实测"
            onClick={onExit}
            className="flex size-[18px] items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-content-default"
          >
            <X size={12} strokeWidth={1.8} />
          </button>
        </div>
        {calib === "done" ? (
          <>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-1.5 px-1.5">
              <div className="text-[30px] font-semibold leading-none tabular-nums text-content-emphasis">{measured}</div>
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
                onClick={() => { setElapsed(0); setCalib("ready"); }}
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
function InterviewSettingsCard({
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
  // 语速输入走本地草稿：blur/回车才钳制提交，打字途中不被钳制跳值
  const [speedDraft, setSpeedDraft] = useState(String(speed));
  useEffect(() => setSpeedDraft(String(speed)), [speed]);
  const commitSpeed = () => {
    const n = Number.parseInt(speedDraft, 10);
    const next = Number.isFinite(n) ? clampInterviewSpeed(n) : speed;
    setSpeedDraft(String(next));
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
              onChange={(e) => setSpeedDraft(e.target.value.replace(/\D/g, "").slice(0, 4))}
              onBlur={commitSpeed}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-content-default outline-none"
            />
            <span className="shrink-0 text-[11px] text-neutral-400">{isEn ? "词/分" : "字/分"}</span>
          </div>
          <button
            type="button"
            title="语速实测：读一段固定文本，按停后折算语速"
            onClick={onBeginCalib}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-border-subtle bg-white text-content-default transition-colors hover:bg-neutral-50"
          >
            <Mic size={14} strokeWidth={1.8} />
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * 右栏成稿区：操作行 + 参数插槽 + 富文本卡 + 事实锁 + 素材区。
 * docEditing / editBaseRef 状态在编辑器持有（会话切换要联动清编辑态、暂存草稿），这里只渲染与交互。
 */

export function DocPane({
  content,
  setContent,
  streaming,
  docEditing,
  setDocEditing,
  docDirty,
  editBaseRef,
  save,
  onDiscard,
  title,
  sceneLabel,
  isReply,
  isInterview,
  duration,
  pickDuration,
  language,
  pickLanguage,
  speed,
  pickSpeed,
  advisorId,
  advisorName,
  approved,
  approveNum,
  undoNum,
  factsText,
  useMaterials,
  experiences,
  awards,
  expIds,
  setExpIds,
  awdIds,
  setAwdIds,
  mails,
  mailIds,
  onToggleMail,
  params,
}: {
  content: string;
  setContent: (v: string) => void;
  streaming: boolean;
  docEditing: boolean;
  setDocEditing: (v: boolean) => void;
  docDirty: boolean;
  editBaseRef: { current: string };
  save: () => Promise<boolean>;
  /** 「不保存」丢弃编辑时清掉该会话的编辑草稿（否则下次进会话被丢弃内容会复活） */
  onDiscard: () => void;
  /** 下载兜底名（场景名） */
  sceneLabel: string;
  /** 标题原文（未手改时为空串），下载名用它 */
  title: string;
  isReply: boolean;
  /** 面试场景：荣誉奖项卡位换讲稿设置卡，字数旁给预估时长 */
  isInterview: boolean;
  /** 面试讲稿设置（时长/语言/语速，改动记忆在 editor 侧走 ls） */
  duration: string;
  pickDuration: (v: string) => void;
  language: string;
  pickLanguage: (v: string) => void;
  /** 当前语言的语速（字/词每分钟），篇幅折算与预估时长共用 */
  speed: number;
  pickSpeed: (lang: "中文" | "英文", v: number) => void;
  advisorId: number | null;
  advisorName?: string;
  /** 手动认可的数字（事实锁白名单，随 facts JSON 持久化） */
  approved: string[];
  approveNum: (n: string) => void;
  undoNum: (n: string) => void;
  /** 溯源比对用的事实素材全文（fullFactsText + toolFacts） */
  factsText: string;
  useMaterials: boolean;
  /** 回复场景：该导师全部往来（新 → 旧）、勾选注入的 mailIds 与切换回调 */
  mails: MailPreview[];
  mailIds: number[];
  onToggleMail: (id: number) => void;
  /** 勾选的经历/荣誉（写作展示范围） */
  experiences: StatementExp[];
  awards: StatementAward[];
  expIds: number[];
  setExpIds: Dispatch<SetStateAction<number[]>>;
  awdIds: number[];
  setAwdIds: Dispatch<SetStateAction<number[]>>;
  /** 参数行（随场景变化的 StatementParams），由编辑器按场景簇状态渲染 */
  params: ReactNode;
}) {
  const router = useRouter();
  // 编辑态排版工具栏（与邮件撰写栏共用）：execCommand 作用对象 = 正文编辑器
  const docRichRef = useRef<HTMLDivElement | null>(null);
  const { fmt, runCmd } = useFormatToolbar(() => docRichRef.current);
  // 退出编辑但正文有未保存改动 → Word 式询问（保存 / 不保存 / 继续编辑）
  const [confirmExit, setConfirmExit] = useState(false);
  /** 语速实测进行中：校准面板替换讲稿设置卡卡位 */
  const [calibOn, setCalibOn] = useState(false);
  // 流式时正文区贴底
  const docScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = docScrollRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [content, streaming]);

  /** 复制反馈：与对话区同款——图标变勾 1.2s，不弹卡片 */
  const [copied, setCopied] = useState(false);

  /** 复制默认带格式：text/html + text/plain 双格式（copyRichDoc），粘到邮件/Word 都保排版 */
  const copyContent = async () => {
    if (await copyRichDoc(content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } else {
      toast.error("复制失败，请手动选中正文复制");
    }
  };

  /** 下载真 .docx（OOXML，docx 包动态加载）：小四宋体 1.8 倍行距，对齐与字符格式保留 */
  const downloadDoc = () => {
    void downloadHtmlAsDocx(toDocHtml(content), `${title || sceneLabel}.docx`);
  };

  // —— 回复场景：放进对话面板发送框 ——
  const pushToMail = () => {
    if (!advisorId) return;
    sessionStorage.setItem(
      "mail-draft",
      JSON.stringify({
        advisorId,
        subject: title || `Re: 与${advisorName ?? "导师"}的往来`,
        body: docPlain(content),
        html: toDocHtml(content),
      }),
    );
    router.push("/advisors");
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto rounded-xl border-[0.5px] border-black/10 bg-neutral-50 shadow-xs p-2">
      {/* 成稿操作行：与中栏标题行同高，右对齐（ZCode 工具条规范：纯图标 ghost 钮 + tooltip） */}
      <div className="mx-auto flex h-10 w-full max-w-[880px] shrink-0 items-center justify-end gap-1">
        {isReply && advisorId && content.trim() ? (
          <button
            onClick={pushToMail}
            title="转入邮件"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
          >
            <Send size={14} />
          </button>
        ) : null}
        {/* Word 式：默认只读；点编辑进入，有改动保存键才可用，保存后回到只读。
            按钮全部素图标（浅色基调），状态只靠图标深浅表达，不用常驻底色/深色块 */}
        {docEditing ? (
          <button
            onClick={() => {
              void (async () => {
                if (await save()) {
                  setDocEditing(false);
                  editBaseRef.current = content;
                }
              })();
            }}
            disabled={!docDirty}
            title="保存"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-700 transition-colors hover:bg-black/5 disabled:cursor-default disabled:text-neutral-300"
          >
            <Save size={18} />
          </button>
        ) : null}
        <button
          onClick={() => {
            if (docEditing) {
              // 再点编辑 = 退出：有未保存改动先询问（保存/不保存/继续编辑），干净则直接退出
              if (docDirty) setConfirmExit(true);
              else {
                setDocEditing(false);
                editBaseRef.current = content;
              }
            } else {
              editBaseRef.current = content;
              setDocEditing(true);
              // 首次进入编辑提示退出方式：同一枚铅笔兼任退出
              if (!localStorage.getItem("statement-edit-hint")) {
                toast("再点一次铅笔可退出编辑", { duration: 3000 });
                localStorage.setItem("statement-edit-hint", "1");
              }
            }
          }}
          disabled={streaming || (!docEditing && !content.trim())}
          title={docEditing ? "完成" : "编辑"}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-black/5 disabled:cursor-default disabled:text-neutral-300",
            docEditing ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800",
          )}
        >
          <Pencil
            key={docEditing ? 1 : 0}
            size={docEditing ? 18 : 14}
            strokeWidth={docEditing ? 2.4 : 2}
            className="pencil-pop"
          />
        </button>
          <button
            onClick={() => void copyContent()}
            disabled={!content.trim()}
            title="复制"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
        <button
          onClick={downloadDoc}
          disabled={!content.trim()}
          title="下载"
          className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
        >
          <Download size={14} />
        </button>
      </div>

      {/* 参数行：随场景变化 */}
      {params}

      {/* 编辑器：contenteditable 富文本（正文以受约束的 HTML 片段存储），流式期间只读实时渲染。
          卡内上下各留一条固定带：顶带=编辑态排版工具栏（QQ 邮箱式，正文从带下方开始滚动），
          底带=右下角实时字数——正文只在中部滚动，任何滚动位置都不进入上下带。
          contenteditable 的内容高度不参与 flex 计算，右栏不会被长文撑破 */}
      <div
        data-quote-source="doc"
        className={cn(
          // min-h 兜底：手机横屏竖直空间太小，flex-1 会被固定段挤成几十像素——
          // 卡保住可读下限，右栏整体转为栏内滚动
          "relative mx-auto mt-2 min-h-[220px] w-full max-w-[880px] flex-1 overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors",
          // 编辑态换 overflow-visible：雾溪光带画在边框外侧，hidden 会把整圈裁掉（reduced-motion 时退化为静态蓝边）
          docEditing
            ? "editing-fx overflow-visible border-transparent shadow-[0_0_0_1px_rgba(125,211,252,0.3),0_1px_2px_rgba(0,0,0,0.03),0_0_12px_2px_rgba(103,232,249,0.22)]"
            : "border-neutral-200/80",
        )}
      >
        {docEditing && !streaming ? (
          <div className="absolute inset-x-0 top-0 flex h-9 shrink-0 items-center justify-center border-b border-neutral-100">
            <RichToolbar onCmd={runCmd} active={fmt} />
          </div>
        ) : null}
        <RichText
          scrollRef={(el) => (docScrollRef.current = el)}
          editorRef={(el) => (docRichRef.current = el)}
          value={streaming ? toDocHtml(trimPartialTag(content)) + "▍" : toDocHtml(content)}
          onChange={setContent}
          disabled={!docEditing || streaming}
          placeholder={streaming ? "" : "点右上「编辑」后可修改正文；生成与修改结果会自动出现在这里"}
          style={{ fontFamily: "'Noto Serif SC', 'Songti SC', 'SimSun', serif" }}
          className={cn(
            "absolute inset-x-0 top-9 bottom-7 overflow-y-auto px-7 pb-3 text-[15px] leading-[1.8] tracking-[0.02em] text-content-default [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-neutral-200 [&_blockquote]:pl-3 [&_li]:my-0.5 [&_p]:my-[0.4em]",
          )}
        />
        {/* 右下角实时字数；面试讲稿另按语速折算预估时长，精确到秒（英文按词数，中文按字数） */}
        {content.trim() ? (
          <span className="pointer-events-none absolute right-4 bottom-2 select-none text-[11px] tabular-nums text-neutral-400">
            {docWords(content)} 字
            {isInterview ? ` · 约 ${interviewDurationLabel(docPlain(content), language, speed)}` : ""}
          </span>
        ) : null}
      </div>

      {/* 事实锁：提示行 + 管理弹窗（确认/撤销只在弹窗内生效） */}
      {content.trim() ? (
        <FactLock body={docPlain(content)} factsText={factsText} approved={approved} onApprove={approveNum} onUndo={undoNum} />
      ) : null}

      {/* 下区：随场景分流的素材区（回复=往来邮件，面试=经历+讲稿设置，其余=经历/荣誉勾选）。
          固定带高让正文卡高度与场景无关（套磁信满列表实测 198px），卡内自行滚动；
          短屏（手机横屏）按 30vh 缩，别让固定带吃掉正文卡 */}
      <div className="mx-auto mt-2 h-[min(198px,30vh)] w-full max-w-[880px] shrink-0">
        {useMaterials ? (
          // 经历/荣誉保持两栏卡片，点行走行下展开详情核对。
          // 面试场景荣誉不设勾选（奖项由 AI 自行取舍），格位换成讲稿设置卡。
          // 行高必须 minmax(0,1fr) 钉死：隐式 auto 行会随内容撑高，卡片 h-full 跟着长，内部滚动永远不触发、溢出被裁
          <div className="grid h-full grid-cols-2 grid-rows-[minmax(0,1fr)] gap-2.5">
            <CheckCard
              label="经历素材"
              countText={`${expIds.length}/${experiences.length}`}
              emptyText="档案里暂无经历素材"
              onToggle={(id) =>
                setExpIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
              }
              rows={experiences.map((e) => ({
                id: e.id,
                checked: expIds.includes(e.id),
                primary: e.title,
                detail: <ExpDetail exp={e} />,
              }))}
            />
            {isInterview ? (
              calibOn ? (
                <CalibrationCard
                  language={language}
                  onExit={() => setCalibOn(false)}
                  onAdopt={(v) => { pickSpeed(language as "中文" | "英文", v); setCalibOn(false); }}
                />
              ) : (
                <InterviewSettingsCard
                  duration={duration}
                  pickDuration={pickDuration}
                  language={language}
                  pickLanguage={pickLanguage}
                  speed={speed}
                  pickSpeed={pickSpeed}
                  onBeginCalib={() => setCalibOn(true)}
                />
              )
            ) : (
              <CheckCard
                label="荣誉奖项"
                countText={`${awdIds.length}/${awards.length}`}
                emptyText="档案里暂无荣誉奖项"
                onToggle={(id) =>
                  setAwdIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))
                }
                rows={awards.map((a) => ({
                  id: a.id,
                  checked: awdIds.includes(a.id),
                  primary: a.content,
                  detail: <AwardDetail award={a} />,
                }))}
              />
            )}
          </div>
        ) : (
          <MailCheckCard mails={mails} mailIds={mailIds} onToggle={onToggleMail} advisorName={advisorName} />
        )}
      </div>

      {/* 退出编辑确认：丢弃 = 回到进入编辑时的快照 */}
      <ConfirmDialog
        open={confirmExit}
        tone="neutral"
        title="未保存的修改"
        description="正文有尚未保存的修改，退出编辑将丢弃这些改动。"
        confirmText="保存并退出"
        icon={<Save size={16} />}
        confirmIcon={<Save size={13} />}
        secondaryText="不保存"
        secondaryTone="danger"
        onCancel={() => setConfirmExit(false)}
        onSecondary={() => {
          setContent(editBaseRef.current);
          setDocEditing(false);
          onDiscard();
          toast.error("邮件草稿已丢弃", { duration: 3000 });
          setConfirmExit(false);
        }}
        onConfirm={() => {
          void (async () => {
            if (await save()) {
              setDocEditing(false);
              editBaseRef.current = content;
            }
            setConfirmExit(false);
          })();
        }}
      />
    </section>
  );
}
