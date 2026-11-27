"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useRef, useState } from "react";
import { Check, ChevronLeft, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { type PendingQuestion } from "@/lib/ai/agent/types";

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
      setAnswer(curIdx, {
        selected: cur.selected.includes(v) ? cur.selected.filter((x) => x !== v) : [...cur.selected, v],
      });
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
            <Tip label={!hasInput(curIdx) ? "先作答当前题（选择或输入，空格也算）" : undefined}>
              <button
                type="button"
                onClick={() => goto(curIdx + 1)}
                disabled={last || !hasInput(curIdx)}
                aria-label="下一题"
                className="flex size-6 cursor-pointer items-center justify-center rounded-md text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900 disabled:pointer-events-none disabled:text-neutral-300"
              >
                <ChevronRight size={14} />
              </button>
            </Tip>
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
                <span
                  className={cn(
                    "min-w-0 flex-1 font-medium leading-normal",
                    selected ? "text-neutral-900" : "text-neutral-800",
                  )}
                >
                  {o}
                </span>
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
              <span className="mt-px w-5 shrink-0 text-[14px] font-medium leading-normal text-neutral-400">
                {q.options.length + 1}.
              </span>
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
          <Tip label={!allAnswered ? "还有未作答的问题（每题需选择或输入，空格也算）" : undefined}>
            <button
              type="button"
              onClick={submit}
              disabled={!allAnswered}
              className="cursor-pointer rounded-lg bg-neutral-900 px-3.5 py-1.5 text-[13px] font-medium text-white transition-colors hover:bg-neutral-700 disabled:pointer-events-none disabled:cursor-not-allowed disabled:bg-neutral-300"
            >
              提交
            </button>
          </Tip>
        </div>
      </div>
    </div>
  );
}
