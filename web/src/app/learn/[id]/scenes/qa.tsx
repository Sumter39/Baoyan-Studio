"use client";

import { BookOpen, Check, FileText, ListFilter, Loader2, Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Popover } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { BotAvatar, BorderBeam, ThinkingOrbs } from "../agent-ui";
import type { DemoCitation, DemoCourse, DemoPoint, DemoQa } from "../../demo-data";
import { weightedQuizOrder } from "../../mastery";

const SCOPES = ["本课程", "全部课程", "材料库"] as const;

type ExecRow = { label: string; detail: string };

/** 一轮演示生成：思考段逐条浮现 → 执行记录逐条完成 → 落为正式回复 */
type Pending = {
  segs: string[];
  shown: number;
  execs: ExecRow[];
  execDone: number;
  answer: string;
  citations?: DemoCitation[];
  action?: "quiz";
};

/** 按问句关键词路由到课件里的真实内容，代替「演示：接入后会……」式说明文 */
function routeAnswer(q: string, point: DemoPoint, course: DemoCourse) {
  const cite = { pointId: point.id, label: point.title, page: point.source.page, snippet: point.source.snippet };
  if (/混|区别|差异|对比/.test(q)) return { text: point.confuse, cite };
  if (/题|考|测|练/.test(q)) {
    const first = weightedQuizOrder(course).find((x) => x.pointId === point.id) ?? weightedQuizOrder(course)[0];
    return {
      text: first ? `第一题：${first.stem}` : "题库为空",
      action: "quiz" as const,
      cite,
    };
  }
  if (/页|出处|原文|来源|哪里/.test(q)) {
    return { text: `出自 ${point.source.file} 第 ${point.source.page} 页：${point.source.snippet}`, cite };
  }
  return { text: point.oneLiner, cite };
}

export function QaScene({
  course,
  point,
  prefill,
  onCite,
  onSaveNote,
  onQuiz,
}: {
  course: DemoCourse;
  point: DemoPoint;
  /** 从阅读器「转入问答」带入的引用文本（作为初始输入） */
  prefill?: string;
  onCite: (id: string) => void;
  onSaveNote: (pointId: string, text: string) => void;
  /** 回复里的「去自测」直达自测场景 */
  onQuiz: () => void;
}) {
  const [scope, setScope] = useState<(typeof SCOPES)[number]>("本课程");
  const [chapterSel, setChapterSel] = useState<string[]>([]);
  const [messages, setMessages] = useState<DemoQa[]>(course.qa);
  const [savedIds, setSavedIds] = useState<Set<string>>(new Set());
  const [input, setInput] = useState(prefill ?? "");
  const [pending, setPending] = useState<Pending | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // 阅读器「转入问答」在场景已挂载时更新输入框（渲染期 props 调参模式，React 官方推荐）
  const [syncedPrefill, setSyncedPrefill] = useState(prefill);
  if (prefill !== syncedPrefill) {
    setSyncedPrefill(prefill);
    if (prefill) setInput(prefill);
  }

  // 生成节奏：思考段 550ms/条 → 执行记录 420ms/条 → 落为正式消息
  useEffect(() => {
    if (!pending) return;
    if (pending.shown < pending.segs.length) {
      const t = setTimeout(() => setPending((p) => (p ? { ...p, shown: p.shown + 1 } : p)), 550);
      return () => clearTimeout(t);
    }
    if (pending.execDone < pending.execs.length) {
      const t = setTimeout(() => setPending((p) => (p ? { ...p, execDone: p.execDone + 1 } : p)), 420);
      return () => clearTimeout(t);
    }
    const t = setTimeout(() => {
      // 闭包里的 pending 即本轮完整状态；setMessages 不能嵌进 setPending updater（StrictMode 双调用会落两条）
      setMessages((old) => [
        ...old,
        {
          id: `a-${old.length + 1}-${Date.now()}`,
          role: "assistant",
          text: pending.answer,
          citations: pending.citations,
          action: pending.action,
        },
      ]);
      setPending(null);
    }, 350);
    return () => clearTimeout(t);
  }, [pending]);

  // 对话流跟随滚动（新消息 / 生成中的思考段都贴底）
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, pending]);

  /** 启动一轮演示生成：答案与引用先行算好，节奏动画只管呈现 */
  function ask(q: string, answer: string, cite?: { label: string; page: number; snippet: string }, action?: "quiz") {
    const citations: DemoCitation[] | undefined = cite
      ? [{ pointId: point.id, label: cite.label, page: cite.page, snippet: cite.snippet }]
      : undefined;
    const fileName = point.source.file.replace(/^.*-(?=[^-]*\.)/, "");
    setPending({
      shown: 0,
      execDone: 0,
      segs: [
        `解析问题 · 范围「${scope}」${chapterSel.length ? ` · ${chapterSel.length} 章` : ""}`,
        `定位「${point.title}」`,
        "检索课件原文，组织页级引用",
      ],
      execs: [
        { label: "检索课件", detail: `${fileName} · P.${point.source.page} 命中 2 段` },
        { label: "对齐知识卡", detail: point.title },
      ],
      answer,
      citations,
      action,
    });
  }

  function submit() {
    const q = input.trim();
    if (!q || pending) return;
    setInput("");
    setMessages((old) => [...old, { id: `u-${old.length}-${Date.now()}`, role: "user", text: q }]);
    const r = routeAnswer(q, point, course);
    ask(q, r.text, r.cite, r.action);
  }

  function saveNote(m: DemoQa) {
    const target = m.citations?.[0]?.pointId ?? point.id;
    onSaveNote(target, m.text);
    setSavedIds((old) => new Set(old).add(m.id));
    const title = target === point.id ? point.title : target;
    toast.success(`已存为「${title}」的补充要点`);
  }

  return (
    <div className="flex h-full flex-col">
      {/* 范围工具行 */}
      <div className="shrink-0 border-b border-neutral-150 px-5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-0.5 rounded-lg bg-neutral-100 p-0.5">
              {SCOPES.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => setScope(s)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-[11px] transition-colors duration-300",
                    scope === s
                      ? "bg-white font-medium text-[#262626] shadow-[0_1px_2px_#0000000a]"
                      : "text-neutral-500 hover:text-neutral-800",
                  )}
                >
                  {s}
                </button>
              ))}
            </div>
            <Popover
              summary={
                <span className="inline-flex items-center gap-1">
                  <ListFilter className="h-3 w-3" />
                  章节
                  {chapterSel.length > 0 ? (
                    <span className="rounded bg-neutral-900 px-1 text-[9px] leading-3 text-white">
                      {chapterSel.length}
                    </span>
                  ) : null}
                </span>
              }
              summaryClass="inline-flex h-7 items-center rounded-md border border-neutral-200 bg-white px-2 text-[10px] text-neutral-500 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-800"
              title="限定提问范围"
              align="left"
            >
              {(close) => (
                <div className="min-w-[180px]">
                  {course.chapters.map((c) => {
                    const on = chapterSel.includes(c.id);
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setChapterSel((old) => (on ? old.filter((x) => x !== c.id) : [...old, c.id]))
                        }
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-neutral-600 transition-colors duration-300 hover:bg-neutral-50"
                      >
                        <span
                          className={cn(
                            "flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded border",
                            on ? "border-neutral-900 bg-neutral-900 text-white" : "border-neutral-300 text-transparent",
                          )}
                        >
                          <Check className="h-2.5 w-2.5" />
                        </span>
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>
                      </button>
                    );
                  })}
                  <div className="mt-1 flex items-center justify-between border-t border-neutral-100 px-2 pt-1.5">
                    <button
                      type="button"
                      onClick={() => setChapterSel([])}
                      className="text-[11px] text-neutral-400 transition-colors duration-300 hover:text-neutral-700"
                    >
                      清空
                    </button>
                    <button
                      type="button"
                      onClick={() => close()}
                      className="inline-flex h-6 items-center rounded-md bg-neutral-900 px-2 text-[10px] font-medium text-white transition-colors duration-300 hover:bg-neutral-800"
                    >
                      完成
                    </button>
                  </div>
                </div>
              )}
            </Popover>
          </div>
          <button
            type="button"
            onClick={() => onCite(point.id)}
            className="inline-flex max-w-[220px] items-center gap-1 rounded-md bg-neutral-50 px-2 py-1 text-[10px] text-neutral-500 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-800"
          >
            <BookOpen className="h-3 w-3 shrink-0" />
            <span className="truncate">{point.title}</span>
          </button>
        </div>
      </div>

      {/* 对话流：助手 = 头像 + 素排，用户 = 深色气泡 */}
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <div className="flex flex-col justify-end gap-4">
          {messages.map((m) =>
            m.role === "user" ? (
              <div key={m.id} className="flex justify-end">
                <p className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-neutral-900 px-3.5 py-2 text-[12px] leading-5 text-white">
                  {m.text}
                </p>
              </div>
            ) : (
              <div key={m.id} className="flex gap-2.5">
                <BotAvatar size={24} />
                <div className="min-w-0 flex-1 pt-0.5">
                  <p className="text-[12.5px] leading-6 text-[#262626]">{m.text}</p>
                  {m.citations?.length ? (
                    <TooltipProvider delay={300}>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {m.citations.map((c) => (
                          <Tooltip key={`${m.id}-${c.pointId}`}>
                            <TooltipTrigger
                              render={
                                <button
                                  type="button"
                                  onClick={() => onCite(c.pointId)}
                                  className="inline-flex items-center gap-1 rounded-md border border-neutral-200 bg-white px-2 py-1 text-[10px] text-neutral-600 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-900"
                                />
                              }
                            >
                              <FileText className="h-3 w-3" />
                              {c.label} · P.{c.page}
                            </TooltipTrigger>
                            <TooltipContent side="top" className="max-w-[280px]">
                              <p className="text-[11px] leading-4">{c.snippet}</p>
                            </TooltipContent>
                          </Tooltip>
                        ))}
                      </div>
                    </TooltipProvider>
                  ) : null}
                  <div className="mt-1.5 flex items-center gap-2">
                    {m.action === "quiz" ? (
                      <button
                        type="button"
                        onClick={onQuiz}
                        className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-2 py-1 text-[10px] font-medium text-white transition-colors duration-300 hover:bg-neutral-800"
                      >
                        去作答
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => saveNote(m)}
                      disabled={savedIds.has(m.id)}
                      className="inline-flex items-center gap-1 rounded-md px-1 py-0.5 text-[10px] text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-700 disabled:opacity-60"
                    >
                      {savedIds.has(m.id) ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-500" />
                          已存知识卡
                        </>
                      ) : (
                        "存为知识卡"
                      )}
                    </button>
                  </div>
                </div>
              </div>
            ),
          )}

          {/* 生成中：流光边卡 + 思考光点 + 工具行 */}
          {pending ? (
            <div className="flex gap-2.5">
              <BotAvatar size={24} />
              <div className="relative min-w-0 flex-1 overflow-hidden rounded-xl border border-neutral-200 bg-white px-3.5 py-3">
                <BorderBeam />
                <div className="relative">
                  <p className="flex items-center gap-2 text-[11px] font-medium text-neutral-500">
                    <ThinkingOrbs />
                    {pending.execDone < pending.execs.length ? "思考中" : "整理引用"}
                  </p>
                  <div className="mt-1.5 space-y-1">
                    {pending.segs.slice(0, pending.shown).map((s, i) => (
                      <p key={i} className="text-[11px] leading-5 text-neutral-400">
                        {s}
                      </p>
                    ))}
                  </div>
                  <div className="mt-2 space-y-1">
                    {pending.execs.map((e, i) => {
                      const done = i < pending.execDone;
                      const current = i === pending.execDone;
                      return (
                        <div
                          key={e.label}
                          className={cn(
                            "flex items-center gap-2 rounded-lg px-2 py-1 text-[11px]",
                            current && "bg-neutral-50",
                          )}
                        >
                          {done ? (
                            <Check className="h-3 w-3 shrink-0 text-emerald-500" />
                          ) : current ? (
                            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-neutral-400" />
                          ) : (
                            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-neutral-300" />
                          )}
                          <span className={done ? "text-neutral-400" : "text-[#262626]"}>{e.label}</span>
                          <span className="min-w-0 truncate text-[10px] text-neutral-400">{e.detail}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      {/* 快捷提问 + 输入行 */}
      <div className="shrink-0 border-t border-neutral-150 bg-white px-5 pb-3.5 pt-2.5">
        <div className="mb-2 flex flex-wrap gap-1.5">
          <button
            type="button"
            disabled={!!pending}
            onClick={() => {
              const q = `「${point.title}」最容易混的是什么？`;
              setMessages((old) => [...old, { id: `u-${old.length}-${Date.now()}`, role: "user", text: q }]);
              ask(q, point.confuse, { label: point.title, page: point.source.page, snippet: point.source.snippet });
            }}
            className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[10px] text-neutral-500 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-800 disabled:opacity-50"
          >
            最易混
          </button>
          <button
            type="button"
            disabled={!!pending}
            onClick={() => {
              const q = `用一句话总结「${point.title}」`;
              setMessages((old) => [...old, { id: `u-${old.length}-${Date.now()}`, role: "user", text: q }]);
              ask(q, point.oneLiner, { label: point.title, page: point.source.page, snippet: point.source.snippet });
            }}
            className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[10px] text-neutral-500 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-800 disabled:opacity-50"
          >
            一句话
          </button>
          <button
            type="button"
            disabled={!!pending}
            onClick={() => {
              const first = weightedQuizOrder(course).find((x) => x.pointId === point.id) ?? weightedQuizOrder(course)[0];
              const q = "考考我";
              setMessages((old) => [...old, { id: `u-${old.length}-${Date.now()}`, role: "user", text: q }]);
              ask(q, first ? `第一题：${first.stem}` : "题库为空", undefined, "quiz");
            }}
            className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[10px] text-neutral-500 transition-colors duration-300 hover:border-neutral-300 hover:text-neutral-800 disabled:opacity-50"
          >
            考考我
          </button>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
          className="flex items-center gap-2"
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={
              pending ? "生成中…" : chapterSel.length > 0 ? `向「${scope} · ${chapterSel.length} 章」提问` : `向「${scope}」提问`
            }
            className="h-9 min-w-0 flex-1 rounded-xl border border-neutral-200 bg-white px-3 text-[12px] text-neutral-700 outline-none transition-colors duration-300 placeholder:text-neutral-400 focus:border-neutral-400"
          />
          <button
            type="submit"
            disabled={!!pending}
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-neutral-900 text-white transition-all duration-300 hover:bg-neutral-800 active:translate-y-px disabled:opacity-50"
            aria-label="发送"
          >
            <Send className="h-4 w-4" />
          </button>
        </form>
      </div>
    </div>
  );
}
