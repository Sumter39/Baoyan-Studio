"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleSlash,
  Copy,
  Download,
  History,
  Loader2,
  MessageCircleQuestion,
  Pencil,
  PencilLine,
  Search,
  Wrench,
} from "lucide-react";
import { BorderBeam } from "border-beam";
import { ThinkingOrb } from "thinking-orbs";
import { Composer } from "@/features/writer/statement-composer";
import { GateCard, type GateItemId, type StatementGateItem } from "@/features/writer/statement-gate-card";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { canonDocBlocks, copyRichDoc, diffDocBlocks, docWords, toDocHtml } from "@/lib/doc-html";
import { downloadHtmlAsDocx } from "@/features/writer/docx-export";
import { formatChatTime, type Attachment, type ChatMsg, type CommitRow, type ExecEntry, type MaterialFile, type ParkedState, type PendingQuestion, type QuoteSelection, type ThoughtSeg, AI_TOOL_LABELS } from "@/lib/statement";

/** 思考块秒数：与 ZCode 秒表口径一致（秒级向上取整，最少 1） */
/** 思考分段：新数据 thoughtSegs；旧数据 thought 单字段折算成单段（ZCode：思考按消息内出现顺序渲染成独立块） */
const thoughtSegsOf = (m: ChatMsg): ThoughtSeg[] => m.thoughtSegs ?? (m.thought ? [{ text: m.thought, ms: m.thoughtMs }] : []);
const segSecs = (s: ThoughtSeg) => (s.ms ? Math.max(1, Math.ceil(s.ms / 1000)) : null);

/**
 * 对话流滚动位置记忆（ZCode v4 MU store 同款，逆向 app.asar 得出）：模块级 Map + LRU 上限 200。
 * 只活在本页会话内——SPA 内跨板块导航回来恢复原位；整页刷新/重开应用即失（回默认吸底），不落 localStorage。
 * 记录 = {scrollTop, wasPinnedToBottom}：恢复时贴底过 → 直接吸底，没贴底 → 原位恢复。
 */
type ScrollMem = { scrollTop: number; wasPinnedToBottom: boolean };
const scrollMemMap = new Map<string, ScrollMem>();
function scrollMemPut(key: string, mem: ScrollMem) {
  scrollMemMap.delete(key);
  scrollMemMap.set(key, mem);
  while (scrollMemMap.size > 200) scrollMemMap.delete(scrollMemMap.keys().next().value!);
}
function scrollMemGet(key: string): ScrollMem | null {
  const mem = scrollMemMap.get(key);
  if (mem) scrollMemPut(key, mem); // 命中顺带刷新 LRU 新旧度
  return mem ?? null;
}

/** 对话区纯文本说明的渲染：连续换行（\n\n+）合并为分段、段间固定 8px——模型的空行分段习惯不影响视觉节奏；
 *  段内单换行仍为折行；邮件正文（write_doc/HTML）不受影响 */
function NoteText({ text }: { text: string }) {
  const paras = text
    .replace(/\r\n?/g, "\n")
    .split(/\n{2,}/)
    .filter((p) => p.trim());
  return (
    <div data-quote-source="note" className="min-w-0 space-y-2 text-justify text-[14px] leading-[1.625] text-neutral-800">
      {paras.map((p, i) => (
        <div key={i} className="whitespace-pre-wrap break-words">
          {p}
        </div>
      ))}
    </div>
  );
}

/**
 * 思考块：结构与交互照抄 ZCode 的 Reasoning 组件（app.asar styles-Dv5E6Odo.js 逆向）。
 * 折叠行 = Brain 图标 + 标题 + 右 ChevronRight（hover 显现、展开转 90°）；
 * 流式中标题「正在思考」走渐变流动字，收起时右侧滚动展示思考最新一行（两端渐隐遮罩、视图钉最右）；
 * 展开区 = 左竖线引用样式 + 240px 内滚 + 贴底自动跟随；秒表口径为思考阶段墙钟（秒级向上取整）。
 */
export function ThoughtBlock({ thought, seconds, live = false }: { thought: string; seconds?: number | null; live?: boolean }) {
  const [open, setOpen] = useState(false);
  const userTouched = useRef(false);
  const [liveSeconds, setLiveSeconds] = useState(0);
  useEffect(() => {
    if (!live) return;
    const start = Date.now();
    const tick = () => setLiveSeconds(Math.max(1, Math.ceil((Date.now() - start) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [live]);
  // 收起时展示思考最新一行（ZCode Egn：从后往前找第一个非空行）
  const lastLine = useMemo(() => {
    const lines = thought.replace(/\r\n?/g, "\n").split("\n");
    for (let i = lines.length - 1; i >= 0; i--) {
      const t = lines[i]?.trim() ?? "";
      if (t) return t;
    }
    return "";
  }, [thought]);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const savedScroll = useRef(0);
  // 展开时恢复上次滚动位置（首次为最上面），不自动贴底
  useEffect(() => {
    const el = scrollRef.current;
    if (open && el) el.scrollTop = savedScroll.current;
  }, [open]);
  const shownSeconds = live ? liveSeconds : (seconds ?? (liveSeconds > 0 ? liveSeconds : null));
  return (
    <div className="group/reasoning flex min-w-0 flex-col">
      <button
        onClick={() => {
          userTouched.current = true;
          setOpen((v) => !v);
        }}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <Brain className={`size-4 shrink-0 text-current ${live ? "thinking-breathe" : ""}`} />
        <span className="inline-flex shrink-0 items-center gap-2 whitespace-nowrap" data-reasoning-label="true">
          {live ? (
            <span className="animated-gradient-text font-medium">正在思考</span>
          ) : (
            <>
              <span className="font-medium">思考</span>
              <span className="font-normal">·</span>
              <span className="font-normal tabular-nums">{shownSeconds ? `持续了 ${shownSeconds} 秒` : "持续了几秒"}</span>
            </>
          )}
        </span>
        {live && !open && lastLine ? (
          <span
            ref={(el) => {
              if (el) el.scrollLeft = el.scrollWidth;
            }}
            className="min-w-0 flex-1 overflow-hidden whitespace-nowrap text-[14px] text-neutral-500"
            style={{
              maskImage: "linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%)",
              WebkitMaskImage: "linear-gradient(to right, transparent 0, black 16px, black calc(100% - 16px), transparent 100%)",
            }}
          >
            {lastLine}
          </span>
        ) : null}
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/reasoning:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="pt-3">
          <div
            ref={scrollRef}
            onScroll={(e) => {
              savedScroll.current = e.currentTarget.scrollTop;
            }}
            data-quote-source="thought"
            className="ml-2 max-h-60 space-y-2 overflow-auto border-l border-neutral-200 pl-3.5 text-[14px] leading-[1.625] text-neutral-500"
          >
            <div className="min-w-0 whitespace-pre-wrap break-words">{thought}</div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/**
 * 执行记录折叠条（ZCode 同款）：收起 = 一行摘要「工具 N 次」；展开 = 逐条工具记录。
 * live 态为流式中的实时列表（未决条目显示「进行中…」）；历史态随消息落库，可完整回看。
 */
export function ExecList({ entries, live = false }: { entries: ExecEntry[]; live?: boolean }) {
  const [open, setOpen] = useState(false);
  // 仅记录工具（询问归问答记录展示）；无工具条目则整块不出现
  const toolEntries = entries.filter((e) => e.kind === "tool");
  if (!toolEntries.length) return null;
  return (
    <div className="group/exec mb-1.5 flex min-w-0 flex-col">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <Wrench size={16} className="shrink-0 text-current" />
        <span className="whitespace-nowrap font-medium">执行记录</span>
        {live ? <Loader2 size={14} className="shrink-0 animate-spin text-current" /> : null}
        <span className="font-normal">·</span>
        <span className="whitespace-nowrap font-normal tabular-nums">工具 {toolEntries.length} 次</span>
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/exec:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="ml-2 flex flex-col gap-px border-l border-neutral-200 pb-1.5 pl-3">
          {toolEntries.map((e, i) => (
            <div key={i} className="flex min-w-0 items-center gap-1.5 rounded-md px-1.5 py-1 text-[12px] hover:bg-black/[0.03]">
              {e.kind === "ask" ? (
                <MessageCircleQuestion size={12} className="shrink-0 text-neutral-400" />
              ) : e.label === AI_TOOL_LABELS.write_doc ? (
                <PencilLine size={12} className="shrink-0 text-neutral-400" />
              ) : (
                <Search size={12} className="shrink-0 text-neutral-400" />
              )}
              {e.kind === "tool" ? <span className="w-14 shrink-0 text-neutral-700">{e.label}</span> : null}
              {e.detail && e.label !== AI_TOOL_LABELS.write_doc ? (
                <span className="min-w-0 truncate text-neutral-400">{e.kind === "ask" ? `「${e.detail}」` : e.detail}</span>
              ) : null}
              {e.out ? (
                <span
                  className={cn(
                    "ml-auto flex-none",
                    e.tone === "ok" && "text-emerald-600",
                    e.tone === "fail" && "text-red-500",
                    e.tone === "ask" && "text-blue-600",
                    !e.tone && "text-neutral-400",
                  )}
                >
                  {e.out}
                </span>
              ) : (
                <span className="ml-auto flex-none text-neutral-300">进行中…</span>
              )}
              {e.at ? (
                <span className="shrink-0 tabular-nums text-neutral-400/60">
                  {new Date(e.at).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}
                </span>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 问答记录（ZCode 同款）：从当轮 exec 的 ask 条目渲染「已询问 N 个问题」折叠条，
 * 展开为「问题（加重）→ 回答（灰字）」对；与思考块/问答卡同一套缩进视觉。
 */
function AskRecord({ entries }: { entries: ExecEntry[] }) {
  const [open, setOpen] = useState(true);
  const pairs = entries.filter((e) => e.kind === "ask");
  if (!pairs.length) return null;
  return (
    <div className="group/q flex min-w-0 flex-col">
      <button
        onClick={() => setOpen((v) => !v)}
        className="inline-flex max-w-full min-w-0 cursor-pointer items-center gap-2 self-start text-left text-[14px] text-neutral-500 transition-colors hover:text-neutral-700"
      >
        <MessageCircleQuestion size={15} className="shrink-0" />
        <span className="whitespace-nowrap">已询问 {pairs.length} 个问题</span>
        <ChevronRight
          className={`size-4 shrink-0 text-current transition-[opacity,transform] ${open ? "rotate-90 opacity-100" : "rotate-0 opacity-0 group-hover/q:opacity-100"}`}
        />
      </button>
      {open ? (
        <div className="ml-2 mt-2 space-y-2.5 border-l border-neutral-200 pl-3.5">
          {pairs.map((e, i) => (
            <div key={i}>
              <p className="text-[14px] font-medium leading-[1.625] text-neutral-800">{e.detail}</p>
              <p className="mt-0.5 text-[14px] leading-[1.625] text-neutral-500">{(e.out ?? "").replace(/^已回答：/, "")}</p>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/**
 * 待答表单（ZCode elicitation 同款，按截图重制）：题干直排头部（无徽标、无折叠、无 ×），
 * 右上角 ‹ n/N › 翻题；编号选项行（单选点击即选并前进；多选 checkbox 勾选）+ 编号自定义回答行；
 * 底部右侧 提交（全部题作答后才可点）——不允许放弃挂起的询问，回答是唯一出路；键盘：方向键/Tab 行间移动、
 * Space/Enter 选中当前行、Enter 在自定义行提交（Shift+Enter 换行）。占用输入框槽位。
 */
export function AskPendingForm({
  questions,
  onSubmit,
}: {
  questions: PendingQuestion[];
  onSubmit: (answers: { question: string; answer: string }[]) => void;
}) {
  const [curIdx, setCurIdx] = useState(0);
  const [answers, setAnswers] = useState(questions.map(() => ({ selected: [] as string[], custom: "" })));
  const answersRef = useRef(answers); // 镜像：连续点击时读写恒为最新，不依赖渲染闭包
  const [active, setActive] = useState(-1); // 键盘焦点行：0..N-1 = 选项，N = 自定义回答行
  const inputRefs = useRef<(HTMLTextAreaElement | null)[]>([]);
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    rootRef.current?.focus(); // 出现即聚焦：键盘导航的入口
  }, []);
  if (!questions.length) return null;
  const last = curIdx === questions.length - 1;
  const q = questions[curIdx];
  const a = answers[curIdx];
  const rows = q.options.length + 1; // 末行 = 自定义回答
  const writeAnswers = (next: Array<{ selected: string[]; custom: string }>) => {
    answersRef.current = next;
    setAnswers(next);
  };
  const setAnswer = (i: number, patch: Partial<{ selected: string[]; custom: string }>) =>
    writeAnswers(answersRef.current.map((x, xi) => (xi === i ? { ...x, ...patch } : x)));
  const goto = (i: number) => {
    setCurIdx(Math.max(0, Math.min(questions.length - 1, i)));
    setActive(-1);
  };
  // 作答判定：有选择或自定义行有输入即算（空白字符也算，不 trim）；提交需全部题作答、下一题需当前题作答
  const hasInput = (i: number) => answers[i].selected.length > 0 || answers[i].custom.length > 0;
  const allAnswered = questions.every((_, i) => hasInput(i));
  // 多选题：勾选项与自定义回答合并提交；单选维持互斥——选了选项即视为答案，自定义只在未选时生效
  const answerOf = (i: number) => {
    const a = answersRef.current[i];
    const parts = [...a.selected];
    const custom = a.custom.trim();
    if (questions[i].multiSelect && custom) parts.push(custom);
    return parts.join("、") || custom;
  };
  const submit = () => onSubmit(questions.map((qq, i) => ({ question: qq.question, answer: answerOf(i) })));
  const pick = (v: string) => {
    const cur = answersRef.current[curIdx];
    if (q.multiSelect) {
      setAnswer(curIdx, { selected: cur.selected.includes(v) ? cur.selected.filter((x) => x !== v) : [...cur.selected, v] });
    } else {
      setAnswer(curIdx, { selected: [v] });
      if (!last) goto(curIdx + 1);
    }
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || (e.key === "Tab" && !e.shiftKey)) {
      e.preventDefault();
      setActive((cur) => (cur + 1) % rows);
    } else if (e.key === "ArrowUp" || (e.key === "Tab" && e.shiftKey)) {
      e.preventDefault();
      setActive((cur) => (cur - 1 + rows) % rows);
    } else if (e.key === " " && active >= 0 && active < q.options.length) {
      e.preventDefault();
      pick(q.options[active]);
    } else if (e.key === "Enter" && active >= 0 && active < q.options.length && !q.multiSelect) {
      e.preventDefault();
      pick(q.options[active]);
    } else if (e.key === "Enter" && active === q.options.length) {
      e.preventDefault();
      inputRefs.current[curIdx]?.focus();
    }
  };
  return (
    <div
      ref={rootRef}
      tabIndex={0}
      onKeyDown={onKey}
      className="@container w-full shrink-0 overflow-hidden rounded-xl border border-neutral-200 bg-white shadow-xs outline-none"
    >
      <div className="flex max-h-[min(72dvh,42rem)] flex-col overflow-y-auto overscroll-contain">
        {/* 头部：题干直排 + 右上角 ‹ n/N › 翻题（ZCode 同款）；卡片过窄（<21rem，手机横屏）时翻题器换到题干下方，否则题干只剩五六个字一行 */}
        <div className="flex items-center justify-between gap-3 px-4 pb-1 pt-3.5 @max-[21rem]:flex-col @max-[21rem]:items-start @max-[21rem]:gap-0">
          <p className="min-w-0 flex-1 text-[14px] font-semibold leading-[1.625] text-neutral-900">{q.question}</p>
          <span className="flex shrink-0 items-center pb-1 text-neutral-400 @max-[21rem]:self-end">
            <button
              type="button"
              onClick={() => goto(curIdx - 1)}
              disabled={curIdx === 0}
              aria-label="上一题"
              className="flex size-6 cursor-pointer items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:pointer-events-none disabled:text-neutral-300"
            >
              <ChevronLeft size={14} />
            </button>
            <span className="min-w-[3.5rem] text-center text-[13px] tabular-nums text-neutral-500">
              {curIdx + 1} / {questions.length}
            </span>
            <button
              type="button"
              onClick={() => goto(curIdx + 1)}
              disabled={last || !hasInput(curIdx)}
              title={!hasInput(curIdx) ? "先作答当前题（选择或输入，空格也算）" : undefined}
              aria-label="下一题"
              className="flex size-6 cursor-pointer items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:pointer-events-none disabled:text-neutral-300"
            >
              <ChevronRight size={14} />
            </button>
          </span>
        </div>
        {/* 编号选项行 + 编号自定义回答行 */}
        <div className="flex flex-col gap-0.5 px-2 py-1.5">
          {q.options.map((o, n) => {
            const selected = a.selected.includes(o);
            return (
              <button
                key={o}
                type="button"
                role={q.multiSelect ? "checkbox" : "option"}
                aria-checked={q.multiSelect ? selected : undefined}
                aria-selected={q.multiSelect ? undefined : selected}
                onClick={() => {
                  setActive(n);
                  pick(o);
                }}
                className={cn(
                  "flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-[14px] outline-none transition-colors",
                  selected ? "bg-neutral-200/70" : "hover:bg-neutral-100",
                )}
              >
                {q.multiSelect ? (
                  <span
                    className={cn(
                      "flex size-4 shrink-0 items-center justify-center rounded-sm border",
                      selected ? "border-neutral-800 bg-neutral-800 text-white" : "border-neutral-300 text-transparent",
                    )}
                  >
                    <Check size={12} />
                  </span>
                ) : (
                  <span className="w-5 shrink-0 text-[14px] font-medium text-neutral-400">{n + 1}.</span>
                )}
                <span className={cn("min-w-0 flex-1 font-medium leading-normal", selected ? "text-neutral-900" : "text-neutral-800")}>{o}</span>
              </button>
            );
          })}
          <div
            className={cn(
              "flex w-full cursor-text items-start gap-3 rounded-lg px-3 py-2 transition-colors",
              a.custom.trim() ? "bg-neutral-200/70" : "hover:bg-neutral-100",
            )}
            onClick={(e) => {
              if (e.target !== inputRefs.current[curIdx]) inputRefs.current[curIdx]?.focus();
            }}
          >
            {/* 序号只在单选题出现（多选选项是 checkbox，前面没有数字，自定义行也不带）；多选留空对齐 */}
            {q.multiSelect ? (
              <span className="w-5 shrink-0" />
            ) : (
              <span className="mt-px w-5 shrink-0 text-[14px] font-medium leading-normal text-neutral-400">{q.options.length + 1}.</span>
            )}
            <textarea
              ref={(el) => {
                inputRefs.current[curIdx] = el;
              }}
              value={a.custom}
              onChange={(e) => setAnswer(curIdx, { custom: e.currentTarget.value })}
              rows={1}
              placeholder="输入你的回答..."
              className="h-auto max-h-[5lh] min-h-5 min-w-0 flex-1 resize-none overflow-y-auto border-0 bg-transparent px-0 py-0 text-[14px] font-medium leading-normal text-neutral-800 outline-none placeholder:font-normal placeholder:text-neutral-400"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  // 空白字符也算输入（onChange 已即时入状态）；末题回车仅在可提交时触发，未题回车即前进
                  if (e.currentTarget.value.length) {
                    if (last) {
                      if (allAnswered) submit();
                    } else goto(curIdx + 1);
                  }
                }
              }}
            />
          </div>
        </div>
        {/* 底部：提交 = 全部题作答后可点（不允许放弃挂起的询问） */}
        <div className="flex items-center justify-end border-t border-neutral-100 px-4 py-2.5">
          <button
            type="button"
            onClick={submit}
            disabled={!allAnswered}
            title={!allAnswered ? "还有未作答的问题（每题需选择或输入，空格也算）" : undefined}
            className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-neutral-300"
          >
            提交
          </button>
        </div>
      </div>
    </div>
  );
}
/**
 * 产出卡的结果区：展开后「对比 / 正文」双视图——对比 = 与上一稿的块级 diff（同版本图谱详情面板的渲染），
 * 正文 = 该版全文的干净渲染（与右栏正文同排版，可划选摘录）。
 * 收起为一条窄条；展开为普通流内区块（同思考块的展开方式），限高内滚——不遮盖后续消息，
 * 对话流整体高度不因浮层溢出变化，滚动条空间由容器的 scrollbar-gutter 预留。
 */
function ResultDiff({
  open,
  onToggle,
  prev,
  content,
}: {
  open: boolean;
  onToggle: () => void;
  prev: string | null;
  content: string;
}) {
  const [view, setView] = useState<"diff" | "text">("diff");
  const blocks = useMemo(() => diffDocBlocks(prev ?? "", content), [prev, content]);
  const add = blocks.filter((b) => b.type === "add").length;
  const del = blocks.filter((b) => b.type === "del").length;
  const words = useMemo(() => docWords(content), [content]);
  // 正文视图与对比视图同一套块渲染（canon 规范块 + 相同段距），段距不再随存储 HTML 里的换行走
  const fullBlocks = useMemo(() => canonDocBlocks(content), [content]);
  return (
    <div className="min-w-0">
      <button
        onClick={onToggle}
        className={`flex w-full items-center gap-2 bg-black/[0.035] px-3 py-1.5 text-[12px] text-neutral-600 transition-colors hover:bg-black/[0.06] hover:text-neutral-800 ${
          open ? "rounded-t-lg" : "rounded-lg"
        }`}
      >
        <span>邮件</span>
        <span className="tabular-nums text-emerald-600">+{add}</span>
        <span className="tabular-nums text-red-500">−{del}</span>
        <span className="ml-auto shrink-0 tabular-nums">{words} 字</span>
        <ChevronRight className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
      </button>
      {open ? (
        <div className="rounded-b-lg border-x border-b border-neutral-200/80 bg-white">
          <div className="flex items-center gap-1 border-b border-neutral-100 px-2 py-1.5">
            {(["diff", "text"] as const).map((v) => (
              <button
                key={v}
                onClick={() => setView(v)}
                className={cn(
                  "rounded-md px-2 py-0.5 text-[11px] transition-colors",
                  view === v ? "bg-neutral-200/80 text-neutral-800" : "text-neutral-400 hover:text-neutral-700",
                )}
              >
                {v === "diff" ? "对比" : "正文"}
              </button>
            ))}
          </div>
          <div
            data-quote-source="result"
            className="max-h-72 overflow-auto scroll-inset-b px-3 py-2.5"
          >
            {view === "diff" ? (
              <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800 [&_p]:m-0">
                {blocks.map((h, i) =>
                  h.type === "add" ? (
                    <div
                      key={i}
                      className="-mx-1 rounded bg-emerald-50 px-1.5 py-1 text-neutral-800"
                      dangerouslySetInnerHTML={{ __html: h.html }}
                    />
                  ) : h.type === "del" ? (
                    <div
                      key={i}
                      className="-mx-1 rounded bg-red-50/70 px-1.5 py-1 text-neutral-400 [&_p]:line-through [&_p]:decoration-red-300 [&_p]:text-neutral-400"
                      dangerouslySetInnerHTML={{ __html: h.html }}
                    />
                  ) : (
                    <div key={i} dangerouslySetInnerHTML={{ __html: h.html }} />
                  ),
                )}
              </div>
            ) : (
              <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800 [&_p]:m-0 [&_strong]:font-semibold">
                {fullBlocks.map((html, i) => (
                  <div key={i} dangerouslySetInnerHTML={{ __html: html }} />
                ))}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** 中区·对话流（参考 ZCode 的 历史 | 对话 | 结果）：指令气泡 + 产出/询问卡 + 指令输入；生成由对话意图驱动 */
export function ChatPanel({
  messages,
  streaming,
  streamPhase,
  liveThought,
  liveThoughtSegs = [],
  liveExec,
  liveText,
  parked,
  pendingAction,
  canSend,
  gateItems = [],
  onGateItem,
  gateKey,
  files,
  commits,
  docTitle,
  scrollKey,
  onSend,
  onResumeAsk,
  onStop,
  onEditRerun,
  selections,
  onRemoveSelection,
  onClearSelections,
}: {
  messages: ChatMsg[];
  streaming: boolean;
  streamPhase: "thinking" | "writing" | null;
  liveThought: string;
  /** 流式中已完成的思考分段（续跑时为挂起轮的既有段，ZCode：新思考独立成块排在问答记录之后） */
  liveThoughtSegs?: ThoughtSeg[];
  /** 流式中本轮执行记录的实时列表（完成随消息落库） */
  liveExec: ExecEntry[];
  /** 流式中的 agent 对话区文本（输出分工：模型文本回复只在对话区） */
  liveText: string;
  /** 挂起的询问：ask_user 暂停后的待答展示（流式槽位渲染） */
  parked: ParkedState | null;
  pendingAction: string;
  canSend: boolean;
  /** 对话门禁：右侧参数卡还缺的必填项（非空时引导卡占输入框槽位；观战窗口传空） */
  gateItems?: StatementGateItem[];
  /** 引导卡条目点击：编辑器把参数卡对应区块滚动到位并高亮 */
  onGateItem?: (id: GateItemId) => void;
  /** 门禁会话标识（场景:会话 id）：变化时引导卡重挂、演示动画从头播 */
  gateKey?: string;
  files: MaterialFile[];
  commits: CommitRow[];
  /** 会话标题：消息下载文件名用 */
  docTitle: string;
  /** 滚动位置记忆的 key（= 会话 id）；null = 未落库新会话，只跟随吸底不记忆 */
  scrollKey?: string | null;
  onSend: (instruction: string, attachments: Attachment[], quote: string | null) => void;
  /** 挂起询问作答：逐题答案作为 ask_user 工具结果续跑同一回合 */
  onResumeAsk: (answers: { question: string; answer: string }[]) => void;
  /** 终止本轮生成（流式中发送按钮变停止方块，ZCode 同款交互） */
  onStop?: () => void;
  /** ZCode 式编辑重发：剔除该轮（含其回复）→ 正文回退 → 按新文本重新生成；只有最后一条用户消息可编辑 */
  onEditRerun: (idx: number, text: string) => void;
  selections: QuoteSelection[];
  onRemoveSelection: (id: string) => void;
  onClearSelections: () => void;
}) {
  // 用户消息的就地编辑与复制反馈；结果区单开互斥
  const [editingIdx, setEditingIdx] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  const [copiedIdx, setCopiedIdx] = useState<number | null>(null);
  const [openDiffIdx, setOpenDiffIdx] = useState<number | null>(null);
  // 每条产出的对比基准：与版本图谱完全同源——diff 双方都用提交链内容（时间正序的上一个提交 → 本条提交），
  // 恢复/保存节点也算一版，恢复后的新一轮自然跟恢复到的版本比。无提交记录时退回消息内容本身。
  // 系统行（手动编辑/恢复）挂到本版 commit 时拿到对比，没有 commit（正文无变化）就没有对比框；
  // diff 基准：恢复节点取恢复前的 HEAD（parent 是恢复目标自己，跟它比恒为空差），其余节点取 parent 链
  const diffSides = useMemo(() => {
    const map = new Map<number, { prev: string | null; content: string }>();
    const idxOfMsg = new Map<number, number>();
    commits.forEach((c, idx) => {
      if (c.messageIndex != null) idxOfMsg.set(c.messageIndex, idx);
    });
    const byId = new Map(commits.map((c) => [c.id, c]));
    messages.forEach((m, i) => {
      // 产出卡挂两类行：assistant（该轮版本节点，灰条+加减数+复制/下载）与 system（手动编辑/恢复/中止）
      if (m.role === "user") return;
      const idx = idxOfMsg.get(i);
      if (idx == null) return;
      else {
        const node = commits[idx];
        const prevNode =
          node.action === "restore"
            ? idx > 0 ? commits[idx - 1] : null
            : node.parentId != null ? byId.get(node.parentId) : null;
        map.set(i, { prev: prevNode ? prevNode.content : null, content: node.content });
      }
    });
    return map;
  }, [messages, commits]);
  // 只允许编辑最后一条用户消息（ZCode 语义）：保存 = 剔除该轮并按新文本重发
  const lastUserIdx = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return i;
    return -1;
  }, [messages]);
  // —— 对话流滚动（ZCode v4 同机制）：默认吸底跟随；用户上滑脱离（距底 >48px）→ 底部浮现「滚动到底部」按钮；
  // 位置按 scrollKey 存模块级内存 Map：跨板块导航恢复原位，刷新/重开应用回默认吸底
  const listRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const followRef = useRef(true); // 吸底跟随中（e6()：无记忆即跟随）
  const progTopRef = useRef<number | null>(null); // 最近一次程序化 scrollTop，识别非用户滚动
  const pendingRestoreRef = useRef<number | null>(null);
  const restoredKeyRef = useRef<string | null | undefined>(undefined);
  const memKeyRef = useRef(scrollKey ?? null);
  memKeyRef.current = scrollKey ?? null;
  const lastStateRef = useRef<ScrollMem>({ scrollTop: 0, wasPinnedToBottom: true });
  const [jumpable, setJumpable] = useState(false); // 按钮显隐（ZCode Ye = !following && 有内容）
  const pinnedNow = (el: HTMLDivElement) => el.scrollHeight - el.clientHeight - el.scrollTop <= 48; // ZCode CDn 默认 epsilonPx=48
  // 瞬跳到底（ZCode qt：直接赋值非平滑）；程序化滚动不计为用户滚动
  const stickBottom = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    progTopRef.current = el.scrollTop;
    lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: true };
  }, []);
  // 挂载/换 key：每 key 恢复一次——无记忆或上次贴底 → 默认最下面；否则待内容渲染完恢复原位。
  // 每渲染检查（无依赖数组）：scrollKey 与 messages 可能同批 commit，有依赖数组会漏掉恢复时机
  useLayoutEffect(() => {
    if (restoredKeyRef.current !== scrollKey) {
      restoredKeyRef.current = scrollKey;
      setJumpable(false);
      const mem = scrollKey ? scrollMemGet(scrollKey) : null;
      pendingRestoreRef.current = mem && !mem.wasPinnedToBottom ? mem.scrollTop : null;
      followRef.current = !pendingRestoreRef.current;
      if (!pendingRestoreRef.current) stickBottom();
      return;
    }
    const target = pendingRestoreRef.current;
    const el = listRef.current;
    if (target !== null && el && messages.length) {
      pendingRestoreRef.current = null;
      el.scrollTop = Math.min(target, Math.max(0, el.scrollHeight - el.clientHeight));
      progTopRef.current = el.scrollTop;
      lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: false };
      followRef.current = false;
      setJumpable(true);
    }
  });
  // 内容尺寸变化（流式增量、折叠展开）：跟随中则贴底；脱离时不打扰（ZCode stick-to-bottom 的 resize 通道）
  useEffect(() => {
    const content = contentRef.current;
    if (!content) return;
    const ro = new ResizeObserver(() => {
      if (followRef.current) stickBottom();
    });
    ro.observe(content);
    return () => ro.disconnect();
  }, [stickBottom]);
  // 卸载补写最终态（ZCode Kt 语义）：流式贴底期间离开，回来仍在底部
  useEffect(
    () => () => {
      const key = memKeyRef.current;
      if (key) scrollMemPut(key, lastStateRef.current);
    },
    [],
  );
  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    // 程序化滚动（瞬跳/吸底/恢复赋值）：不重判跟随、不写记忆（ZCode Xt programmatic 分支）
    if (progTopRef.current !== null && Math.abs(el.scrollTop - progTopRef.current) < 1) {
      progTopRef.current = null;
      return;
    }
    const pinned = pinnedNow(el);
    if (pinned !== followRef.current) {
      followRef.current = pinned;
      setJumpable(!pinned && (messages.length > 0 || streaming || !!parked));
    }
    // 用户滚动每次都写记忆（ZCode Xt: user → Jt()）
    lastStateRef.current = { scrollTop: el.scrollTop, wasPinnedToBottom: pinned };
    if (memKeyRef.current) scrollMemPut(memKeyRef.current, lastStateRef.current);
  };
  // 「滚动到底部」（ZCode Zt 链）：恢复跟随 → 瞬跳 → 写记忆
  const jumpToBottom = () => {
    followRef.current = true;
    setJumpable(false);
    stickBottom();
    if (memKeyRef.current) scrollMemPut(memKeyRef.current, lastStateRef.current);
  };
  const composer = (
    <Composer
      files={files}
      disabled={streaming || !canSend}
      streaming={streaming}
      onStop={onStop}
      selections={selections}
      onSend={onSend}
      onRemoveSelection={onRemoveSelection}
      onClearSelections={onClearSelections}
    />
  );
  return (
    <aside className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
      {/* 对话流：ZCode 排版规格——正文 14px、消息间距 20px；scrollbar-gutter 预留滚动条位，展开/收起不推挤内容 */}
      <div
        ref={listRef}
        onScroll={handleListScroll}
        className="mt-5 min-h-0 flex-1 overflow-y-auto pr-1 [scrollbar-gutter:stable] [overflow-anchor:none]"
      >
        <div ref={contentRef} className="mx-auto flex w-full max-w-[768px] flex-col gap-5 px-3 pb-4">
        {messages.map((m, i) => {
          const sides = diffSides.get(i);
          const segs = thoughtSegsOf(m);
          return m.role === "system" ? (
            /* 系统事件行（ZCode 式）：居中字 + 两侧细线；编辑翠绿/恢复琥珀与版本图谱标签同族（无底色垫，用 600 对齐重量）；
               中止 = 中性灰（ZCode workStatus.interrupted 同语义，文案按要求用「对话已中止」） */
            <div key={i} data-mi={i} className="flex min-w-0 flex-col">
              <div
                className={cn(
                  "flex items-center gap-2 text-[12px]",
                  m.content === "邮件已恢复" ? "text-amber-600" : m.content === "对话已中止" ? "text-red-500" : "text-emerald-600",
                )}
              >
                <span className="h-px flex-1 bg-neutral-200/70" />
                {m.content === "邮件已恢复" ? <History size={12} className="shrink-0" /> : m.content === "对话已中止" ? <CircleSlash size={12} className="shrink-0" /> : <PencilLine size={12} className="shrink-0" />}
                <span className="shrink-0">{m.content}</span>
                <span className="h-px flex-1 bg-neutral-200/70" />
              </div>
              {sides ? (
                <div className="mt-2">
                  <ResultDiff
                    open={openDiffIdx === i}
                    onToggle={() => setOpenDiffIdx((cur) => (cur === i ? null : i))}
                    prev={sides.prev}
                    content={sides.content}
                  />
                </div>
              ) : null}
            </div>
          ) : m.role === "user" ? (
            <div key={i} data-mi={i} className="group/user-row relative flex flex-col items-end">
              {editingIdx === i ? (
                <div className="w-[85%] rounded-xl rounded-tr-xs border border-neutral-200/70 bg-[#e8f3fe] p-3">
                  <textarea
                    autoFocus
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") setEditingIdx(null);
                    }}
                    rows={Math.max(2, draft.split("\n").length)}
                    className="w-full resize-none bg-transparent text-[14px] leading-[1.625] text-[#0c274a] outline-none"
                  />
                  <div className="mt-1.5 flex items-center justify-between gap-2">
                    <span className="text-[11px] text-neutral-400">保存将剔除这轮对话并按新指令重新生成</span>
                    <div className="flex gap-1.5">
                      <button
                        onClick={() => setEditingIdx(null)}
                        className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50"
                      >
                        取消
                      </button>
                      <button
                        onClick={() => {
                          const text = draft.trim();
                          setEditingIdx(null);
                          if (text && text !== m.content) onEditRerun(i, text);
                        }}
                        className="rounded-full bg-neutral-900 px-3 py-1 text-[12px] text-white transition-colors hover:bg-neutral-700"
                      >
                        保存并重发
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <>
                  {/* 气泡随内容伸缩，上限封顶留出左侧空隙：长文本在帽内换行，不顶满整行 */}
                  <div className="max-w-[min(36rem,85%)] whitespace-pre-wrap break-words rounded-xl rounded-tr-xs border border-neutral-200/70 bg-[#e8f3fe] px-4 py-2 text-[14px] leading-[1.625] text-[#0c274a]">
                    {m.content}
                  </div>
                  {!streaming && !parked ? (
                    // 动作条常驻可命中（不切 pointer-events）：悬停它=悬停容器（:hover 传播到祖先），移过去不会消失；
                    // 编辑只给最后一条用户消息（ZCode 语义：剔除该轮重发）
                    <div className="absolute right-0 top-full z-10 mt-0.5 flex items-center gap-1 opacity-0 transition-opacity focus-within:opacity-100 group-hover/user-row:opacity-100">
                      <button
                        onClick={() => {
                          void navigator.clipboard.writeText(m.content);
                          setCopiedIdx(i);
                          window.setTimeout(() => setCopiedIdx((cur) => (cur === i ? null : cur)), 1200);
                        }}
                          title="复制"
                          data-tt-side="bottom"
                          className="flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
                      >
                        {copiedIdx === i ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                      </button>
                      {i === lastUserIdx ? (
                        <button
                          onClick={() => {
                            setEditingIdx(i);
                            setDraft(m.content);
                          }}
                            title="编辑并重发"
                            data-tt-side="bottom"
                            className="flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
                        >
                          <Pencil size={14} />
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <div key={i} data-mi={i} className="group flex min-w-0 flex-col">
              {m.exec?.length ? (
                <ExecList entries={m.exec} />
              ) : null}
              {/* ZCode 消息内顺序：思考①（询问前）→ 问答记录 → 思考②…（作答续跑的独立块）→ 正文说明 */}
              {segs[0] ? <ThoughtBlock thought={segs[0].text} seconds={segSecs(segs[0])} /> : null}
              {m.exec?.some((e) => e.kind === "ask") ? (
                <div className="mt-1.5">
                  <AskRecord entries={m.exec} />
                </div>
              ) : null}
              {segs.slice(1).map((s, si) => (
                <div key={si} className="mt-1.5">
                  <ThoughtBlock thought={s.text} seconds={segSecs(s)} />
                </div>
              ))}
              {m.note?.trim() ? (
                <div className="mt-2.5 min-w-0">
                  <NoteText text={m.note} />
                </div>
              ) : null}
              {sides ? (
                <div className="mt-1.5">
                  <ResultDiff
                    open={openDiffIdx === i}
                    onToggle={() => setOpenDiffIdx((cur) => (cur === i ? null : i))}
                    prev={sides.prev}
                    content={sides.content}
                  />
                </div>
              ) : null}
              {/* 元信息 + 工具行：ZCode 助手动作行同款——悬停行才浮现；按钮全墨（ghost text-foreground），
                  时间才是 foreground-subtlest 配方（neutral-700 40% 透明墨）；恢复只走版本图库，无载入钮。
                  复制/下载只在「该轮真的改了邮件」时出现（sides = 该轮的版本节点），目标是该轮产出的那版 */}
              <div className="flex items-center gap-1 py-1 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
                {sides ? (
                  <>
                    <button
                      onClick={() => {
                        void copyRichDoc(sides.content).then((ok) => {
                          if (!ok) {
                            toast.error("复制失败，请手动选中正文复制");
                            return;
                          }
                          setCopiedIdx(i);
                          window.setTimeout(() => setCopiedIdx((cur) => (cur === i ? null : cur)), 1200);
                        });
                      }}
                      title="复制邮件"
                      data-tt-side="bottom"
                      className="flex size-6 items-center justify-center rounded-md text-neutral-700 transition-colors hover:bg-black/5"
                    >
                      {copiedIdx === i ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
                    </button>
                    <button
                      onClick={() => void downloadHtmlAsDocx(toDocHtml(sides.content), `${docTitle || "邮件"}.docx`)}
                      title="下载邮件"
                      data-tt-side="bottom"
                      className="flex size-6 items-center justify-center rounded-md text-neutral-700 transition-colors hover:bg-black/5"
                    >
                      <Download size={14} />
                    </button>
                  </>
                ) : null}
                <span className="ml-auto select-none text-[12px] tabular-nums text-neutral-700/40">{formatChatTime(m.at)}</span>
              </div>
            </div>
          );
        })}
        {streaming ? (
          <div className="min-w-0">
            {liveExec.length ? <ExecList entries={liveExec} live /> : null}
            {liveThoughtSegs.map((s, si) => (
              <div key={si} className={si ? "mt-1.5" : undefined}>
                <ThoughtBlock thought={s.text} seconds={segSecs(s)} />
              </div>
            ))}
            {liveExec.some((e) => e.kind === "ask") ? (
              <div className="mt-1.5">
                <AskRecord entries={liveExec} />
              </div>
            ) : null}
            {liveThought ? (
              <div className={liveThoughtSegs.length || liveExec.some((e) => e.kind === "ask") ? "mt-1.5" : undefined}>
                <ThoughtBlock thought={liveThought} live={streamPhase === "thinking"} />
              </div>
            ) : null}
            {liveText ? (
              <div className="mt-2.5 min-w-0">
                <NoteText text={liveText} />
              </div>
            ) : null}
            {!liveExec.length && !liveThoughtSegs.length && !liveThought && !liveText ? (
              <div className="flex items-center gap-1.5 text-[12px] text-neutral-400">
                <ThinkingOrb state="working" size={20} theme="light" className="shrink-0" aria-hidden="true" />
                <span className="font-medium">{pendingAction}中 · 邮件在右侧同步写入…</span>
              </div>
            ) : null}
          </div>
        ) : parked ? (
          // 挂起轮在消息流里只显示执行记录与思考（ZCode 同款：表单占用输入框槽位，不在流内）
          <div className="min-w-0">
            {parked.exec.length ? <ExecList entries={parked.exec} /> : null}
            {parked.thoughtSegs.map((s, si) => (
              <div key={si} className={si ? "mt-1.5" : undefined}>
                <ThoughtBlock thought={s.text} seconds={segSecs(s)} />
              </div>
            ))}
          </div>
        ) : null}
        </div>
      </div>

      {/* 引用列表 + 指令输入：与消息流同列宽（768px 居中），ChatGPT 同款底部呼吸感 */}
      <div className="relative mx-auto mt-2 w-full max-w-[768px] shrink-0 px-1 pb-2">
        {jumpable ? (
          /* 回到底部按钮（ZCode EOn/Button size:icon 同款=size-7 内 16px 图标）：圆形描边卡底，锚在输入框 dock 上缘居中，上滑脱离时浮现 */
          <button
            type="button"
            aria-label="滚动到底部"
            title="滚动到底部"
            onClick={jumpToBottom}
            className="absolute bottom-full left-1/2 z-30 mb-2 flex size-7 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-neutral-200/70 bg-white text-neutral-700 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            <ArrowDown size={16} />
          </button>
        ) : null}
        {parked ? (
          // ZCode 同款：挂起的询问直接占用输入框的位置（composer 不渲染），提交后输入框回来
          <AskPendingForm questions={parked.questions} onSubmit={onResumeAsk} />
        ) : gateItems.length && !streaming ? (
          // 对话门禁：参数卡必填项没齐，引导卡占输入框槽位（挂起表单同位机制）；
          // 流式中不换卡——终止方块必须留在原位
          <GateCard key={gateKey} items={gateItems} onItem={(id) => onGateItem?.(id)} gateKey={gateKey} />
        ) : streaming ? (
          <BorderBeam size="sm" colorVariant="ice" theme="light">
            {composer}
          </BorderBeam>
        ) : (
          composer
        )}
      </div>
    </aside>
  );
}
