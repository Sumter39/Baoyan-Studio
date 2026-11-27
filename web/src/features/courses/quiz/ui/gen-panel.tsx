"use client";

import { useRef, useState } from "react";
import { Sparkles } from "lucide-react";

import { cn } from "@/lib/utils";
import { Dropdown } from "@/components/ui/dropdown";
import { Segmented } from "@/components/ui/segmented";
import { DifficultySegment } from "./controls";
import {
  GEN_COUNT_MAX,
  GEN_COUNT_PRESETS,
  GEN_TYPES,
  type GenType,
  type QuizGenRequest,
} from "./gen-plan";
import { BTN_SAND_FILLED } from "./styles";
import type { QuestionType } from "../types";

/** 生成设置面板：anchor 在生成按钮下方，随视图/题库切换自动收起（由父组件控制开关）。 */
export function GenPanel({
  chapters,
  defaultChapterId,
  busy,
  onSubmit,
}: {
  chapters: { id: number; title: string }[];
  defaultChapterId: number | null;
  busy: boolean;
  onSubmit: (request: QuizGenRequest) => void;
}) {
  const [chapterId, setChapterId] = useState(defaultChapterId ?? chapters[0]?.id ?? 0);
  const [count, setCount] = useState(5);
  const [customCount, setCustomCount] = useState("");
  const [types, setTypes] = useState<GenType[]>([]);
  const [difficulty, setDifficulty] = useState<1 | 2 | 3>(2);
  const customCountRef = useRef<HTMLInputElement>(null);

  const chapter = chapters.find((c) => c.id === chapterId) ?? chapters[0];
  const countMode = Number(customCount) > 0 ? "custom" : "preset";

  const pickCount = (key: string) => {
    if (key === "custom") {
      setCustomCount(String(count));
      return;
    }
    setCustomCount("");
    setCount(Number(key));
  };

  const changeCustomCount = (raw: string) => {
    const digits = raw.replace(/[^\d]/g, "").slice(0, 2);
    setCustomCount(digits);
  };

  const toggleType = (key: GenType) => {
    setTypes((prev) => (prev.includes(key) ? prev.filter((t) => t !== key) : [...prev, key]));
  };

  const submit = () => {
    if (!chapter || busy) return;
    const finalCount = countMode === "custom" ? Math.min(Number(customCount) || count, GEN_COUNT_MAX) : count;
    onSubmit({
      chapterId: chapter.id,
      chapterTitle: chapter.title,
      count: finalCount,
      types,
      difficulty,
    });
  };

  if (chapters.length === 0) {
    return (
      <div
        role="dialog"
        aria-label="生成练习题设置"
        className="absolute right-0 top-9 z-40 w-[300px] rounded-2xl border-[0.5px] border-neutral-200 bg-white p-3 shadow-[0_8px_28px_rgba(0,0,0,0.10),0_1px_1px_rgba(0,0,0,0.04)] motion-safe:animate-[quiz-menu-in_150ms_cubic-bezier(0.22,1,0.36,1)_both]"
      >
        <p className="py-4 text-center text-[11.5px] text-neutral-500">这门课还没有章节，先补充正文再出题</p>
      </div>
    );
  }

  return (
    <div
      role="dialog"
      aria-label="生成练习题设置"
      className="absolute right-0 top-9 z-40 w-[300px] rounded-2xl border-[0.5px] border-neutral-200 bg-white p-3 shadow-[0_8px_28px_rgba(0,0,0,0.10),0_1px_1px_rgba(0,0,0,0.04)] motion-safe:animate-[quiz-menu-in_150ms_cubic-bezier(0.22,1,0.36,1)_both]"
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[12px] font-medium text-neutral-900">生成练习题</span>
      </div>

      <div className="mt-3 flex flex-col gap-2.5">
        <div className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-[11px] text-neutral-500">范围</span>
          <div className="w-[190px] shrink-0">
            <Dropdown
              value={String(chapter?.id ?? "")}
              // 按课程里的章节顺序原样列，名字直接用章标题，不再拼「第 N 章 ·」
              options={chapters.map((c) => ({ value: String(c.id), label: c.title }))}
              placeholder="选择章节"
              onChange={(value) => setChapterId(Number(value))}
            />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="shrink-0 text-[11px] text-neutral-500">题量</span>
          <Segmented
            label="题量"
            value={countMode === "custom" ? "custom" : String(count)}
            onChange={pickCount}
            items={[
              ...GEN_COUNT_PRESETS.map((n) => ({ key: String(n), label: String(n) })),
              { key: "custom", label: "自定义" },
            ]}
          />
        </div>

        {countMode === "custom" && (
          <div className="flex items-center justify-end gap-2 motion-safe:animate-[quiz-enter_180ms_cubic-bezier(0.22,1,0.36,1)_both]">
            <input
              ref={(el) => {
                customCountRef.current = el;
                // 挂载即预填全选：点开自定义就能直接输入，不用再 Ctrl+A（提交期执行，不依赖 rAF 时序）
                if (el) {
                  el.focus({ preventScroll: true });
                  el.select();
                }
              }}
              value={customCount}
              inputMode="numeric"
              aria-label="自定义题量"
              onChange={(event) => changeCustomCount(event.target.value)}
              onBlur={() => {
                if (!customCount) setCustomCount(String(count));
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter") event.currentTarget.blur();
              }}
              className="h-7 w-[58px] rounded-md bg-neutral-100 px-2 text-right text-[11px] tabular-nums text-neutral-900 outline-none transition-colors focus:bg-neutral-200/60"
            />
            <span className="text-[11px] text-neutral-500">题</span>
            <span className="w-[52px] text-[10.5px] text-neutral-400">最多 {GEN_COUNT_MAX}</span>
          </div>
        )}

        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-neutral-500">题型</span>
          <div className="flex items-center gap-0.5 rounded-[10px] bg-neutral-100 p-1">
            {GEN_TYPES.map((t) => {
              const on = types.includes(t.key);
              return (
                <button
                  key={t.key}
                  type="button"
                  aria-pressed={on}
                  onClick={() => toggleType(t.key)}
                  className={cn(
                    "h-6 rounded-md px-2 text-[11px] transition-colors duration-200",
                    on
                      ? "bg-white font-medium text-neutral-900 shadow-[0_1px_0_rgb(0_0_0_/_0.16)]"
                      : "text-neutral-500 hover:text-neutral-900",
                  )}
                >
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center justify-between gap-3">
          <span className="text-[11px] text-neutral-500">难度</span>
          <DifficultySegment value={difficulty} onChange={setDifficulty} />
        </div>
      </div>

      <button
        type="button"
        className={cn(BTN_SAND_FILLED, "mt-4 w-full justify-center")}
        disabled={busy}
        onClick={submit}
      >
        <Sparkles size={11} className="fill-[#b08850] text-[#b08850]" />
        生成 {countMode === "custom" ? Math.min(Number(customCount) || count, GEN_COUNT_MAX) : count} 题
      </button>
    </div>
  );
}

/** 面板题型 → 生成接口的 types；全不选 = 混合（不限制）。 */
export const genTypesToApi = (types: GenType[]): QuestionType[] | undefined =>
  types.length ? ([...types] as QuestionType[]) : undefined;
