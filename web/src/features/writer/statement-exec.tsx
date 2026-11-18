"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Brain,
  Check,
  ChevronLeft,
  ChevronRight,
  Loader2,
  MessageCircleQuestion,
  PencilLine,
  Search,
  Wrench,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { type ExecEntry, type PendingQuestion, AI_TOOL_LABELS } from "@/lib/statement";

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
export function AskRecord({ entries }: { entries: ExecEntry[] }) {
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
