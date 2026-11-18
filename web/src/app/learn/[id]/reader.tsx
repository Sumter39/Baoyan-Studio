"use client";

import { CornerDownLeft, FileText, MessageSquareText, PanelRightClose, Presentation, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { Popover } from "@/components/ui/popover";
import { BotAvatar } from "./agent-ui";
import type { DemoCourse, DemoFileKind, DemoPoint } from "../demo-data";
import { flatPoints } from "../demo-data";

const iconBtn =
  "flex h-7 w-7 items-center justify-center rounded-md border border-neutral-200 bg-white text-neutral-500 transition-all duration-300 hover:border-neutral-300 hover:text-neutral-900 active:translate-y-px disabled:cursor-not-allowed disabled:opacity-35";

/** 课件正文的演示补白：无知识点落点的页面按页码确定性取句，保证翻页来回内容稳定 */
const FILLERS = [
  "本节先给出问题的直观描述，再逐步引入形式化定义与对应的算法框架。",
  "课件在此处安排了一道课堂练习，用于检验对上述定义的理解。",
  "下一页继续讨论该性质的两个推论，并给出完整的证明思路。",
  "图中示例展示了该过程在 n = 6 时的完整执行轨迹，可对照左侧伪代码逐步跟踪。",
  "注意区分这里给出的两种特殊情况，它们的边界条件并不相同。",
  "该结论在后续章节会被反复引用，建议结合例题加深记忆。",
];

function pointsOnPage(course: DemoCourse, fileName: string, page: number): DemoPoint[] {
  return flatPoints(course)
    .map((x) => x.point)
    .filter((p) => p.source.file === fileName && p.source.page === page);
}

function pageFillers(page: number, count: number): string[] {
  return Array.from({ length: count }, (_, i) => FILLERS[(page * 5 + i * 3) % FILLERS.length]);
}

/** PPTX 幻灯演示数据：封面 + 知识点页 + 章例题页 + 小结，总数与文件页数一致 */
function buildSlides(course: DemoCourse, file: { name: string; pages: number }): { title: string; bullets: string[] }[] {
  const points = flatPoints(course).map((x) => x.point);
  const deck: { title: string; bullets: string[] }[] = [
    {
      title: file.name.replace(/\.[a-z]+$/i, "").replace(/^.*[-_]/, ""),
      bullets: [`${course.name} · 专题串讲`, "内容按课程知识点自动整理"],
    },
    ...points.map((p) => ({ title: p.title, bullets: p.bullets.slice(0, 3) })),
    ...course.chapters.map((c) => ({
      title: `${c.title} · 例题课`,
      bullets: ["课堂练习讲解", "常见错误辨析", c.summary],
    })),
    { title: "小结", bullets: ["易混点对照回顾", "自测与复习安排"] },
  ];
  return deck.slice(0, Math.max(1, file.pages));
}

function KindIcon({ kind, className }: { kind: DemoFileKind; className?: string }) {
  return kind === "pptx" ? (
    <Presentation className={cn("h-3.5 w-3.5", className)} />
  ) : (
    <FileText className={cn("h-3.5 w-3.5", className)} />
  );
}

function splitHighlight(text: string, highlight: string): [string, string] {
  const i = text.indexOf(highlight);
  if (i < 0) return [text, ""];
  return [text.slice(0, i), text.slice(i + highlight.length)];
}

/**
 * 右栏课件阅读器：PDF 页卡 / PPTX 幻灯 mock，页面文字可选中 → 浮出「AI 解读」小卡（演示回复），
 * 一键把选段转入完整问答。文件切换与翻页由父级持有，便于各场景联动跳页。
 */
export function Reader({
  course,
  file,
  page,
  focusPointId,
  onFile,
  onPage,
  onOpenPoint,
  onAskFull,
  onClose,
}: {
  course: DemoCourse;
  file: { name: string; pages: number; kind: DemoFileKind };
  page: number;
  /** 当前聚焦的知识点：出处页正文带高亮标记 */
  focusPointId: string | null;
  onFile: (name: string) => void;
  onPage: (p: number) => void;
  onOpenPoint: (id: string) => void;
  /** 把选中的原文带到完整问答场景 */
  onAskFull: (quote: string) => void;
  onClose: () => void;
}) {
  const [pick, setPick] = useState<{ x: number; y: number; text: string } | null>(null);
  const [interp, setInterp] = useState<{ x: number; y: number; quote: string; reply: string } | null>(null);

  const pagePoints = useMemo(() => pointsOnPage(course, file.name, page), [course, file.name, page]);
  const focusHere = pagePoints.find((p) => p.id === focusPointId) ?? null;
  const lead = focusHere ?? pagePoints[0] ?? null;
  const slides = useMemo(
    () => (file.kind === "pptx" ? buildSlides(course, file) : []),
    [course, file],
  );

  // 划选浮条：mouseup 捕获选区，滚动 / Esc 收起（use-quote-excerpt 同手法）
  useEffect(() => {
    const onHide = () => setPick(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPick(null);
        setInterp(null);
      }
    };
    document.addEventListener("scroll", onHide, true);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("scroll", onHide, true);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  function handleUp() {
    const sel = window.getSelection();
    const text = (sel?.toString() ?? "").replace(/\s+/g, " ").trim();
    if (!sel || sel.isCollapsed || text.length < 2) {
      setPick(null);
      return;
    }
    const rect = sel.getRangeAt(0).getBoundingClientRect();
    setPick({
      x: Math.min(Math.max(rect.left + rect.width / 2, 180), window.innerWidth - 180),
      y: Math.max(8, rect.top - 34),
      text: text.slice(0, 120),
    });
  }

  function interpret() {
    if (!pick) return;
    const quote = pick.text;
    const pt = lead;
    const reply = pt ? `「${pt.title}」：${pt.oneLiner}` : pageFillers(page, 1)[0];
    setInterp({
      x: pick.x,
      y: Math.min(pick.y + 30, window.innerHeight - 220),
      quote,
      reply,
    });
    setPick(null);
    window.getSelection()?.removeAllRanges();
  }

  const jump = (p: number) => onPage(Math.min(file.pages, Math.max(1, p)));

  return (
    <aside className="flex h-full min-w-0 flex-col">
      {/* 顶栏：文件切换 + 翻页 + 收起 */}
      <header className="flex h-10 shrink-0 items-center gap-1.5 px-1">
        <Popover
          summary={
            <span className="inline-flex min-w-0 items-center gap-1.5">
              <KindIcon kind={file.kind} className="shrink-0 text-neutral-500" />
              <span className="min-w-0 truncate text-[12px] font-medium text-[#262626]">{file.name}</span>
            </span>
          }
          summaryClass="inline-flex h-8 min-w-0 max-w-[190px] items-center rounded-lg px-2 text-left transition-colors duration-300 hover:bg-neutral-100"
          title="切换课件"
          align="left"
        >
          {() => (
            <div className="min-w-[240px]">
              {course.files.map((f) => (
                <button
                  key={f.name}
                  type="button"
                  onClick={() => onFile(f.name)}
                  className={cn(
                    "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] transition-colors duration-300",
                    f.name === file.name ? "bg-neutral-100 text-[#171717]" : "text-neutral-600 hover:bg-neutral-50",
                  )}
                >
                  <KindIcon kind={f.kind} className="shrink-0 text-neutral-400" />
                  <span className="min-w-0 flex-1 truncate">{f.name}</span>
                  <span className="shrink-0 text-[10px] tabular-nums text-neutral-400">{f.pages} 页</span>
                </button>
              ))}
            </div>
          )}
        </Popover>
        <span className="ml-auto shrink-0 text-[11px] tabular-nums text-neutral-400">
          {page} / {file.pages}
        </span>
        <button type="button" aria-label="上一页" className={iconBtn} disabled={page <= 1} onClick={() => jump(page - 1)}>
          <span className="text-[13px] leading-none">‹</span>
        </button>
        <button
          type="button"
          aria-label="下一页"
          className={iconBtn}
          disabled={page >= file.pages}
          onClick={() => jump(page + 1)}
        >
          <span className="text-[13px] leading-none">›</span>
        </button>
        <button type="button" aria-label="收起阅读器" title="收起" className={iconBtn} onClick={onClose}>
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </header>

      <div
        onMouseUp={handleUp}
        className="min-h-0 flex-1 overflow-y-auto rounded-xl border-[0.5px] border-black/10 bg-neutral-100 px-4 py-4"
      >
        {file.kind === "pdf" ? (
          <div className="mx-auto flex min-h-full w-full max-w-[520px] flex-col">
            {/* PDF 页卡：白底 A4 质感，正文可选中 */}
            <div className="rounded-lg border border-neutral-200 bg-white px-7 py-7 shadow-[0_1px_2px_#00000008]">
              <p className="border-b border-neutral-100 pb-2 text-[10px] text-neutral-400">{file.name}</p>
              {lead ? (
                <>
                  <h3 className="mt-4 text-[15px] font-semibold leading-6 text-[#171717]">{lead.title}</h3>
                  <p className="mt-2 text-[12px] leading-6 text-neutral-600">{pageFillers(page, 1)[0]}</p>
                </>
              ) : null}
              {(() => {
                if (!lead) {
                  return (
                    <>
                      <h3 className="mt-4 text-[15px] font-semibold leading-6 text-[#171717]">
                        {file.name.replace(/\.[a-z]+$/i, "")} · 第 {page} 节
                      </h3>
                      <div className="mt-2 space-y-3">
                        {pageFillers(page, 3).map((t, i) => (
                          <p key={i} className="text-[12px] leading-6 text-neutral-600">
                            {t}
                          </p>
                        ))}
                      </div>
                    </>
                  );
                }
                const [before, after] = splitHighlight(lead.source.snippet, lead.source.highlight);
                return (
                  <>
                    <p className="mt-3 text-[12.5px] leading-6 text-neutral-700">
                      {before}
                      <mark className="rounded bg-amber-100 px-0.5 text-[#171717]">{lead.source.highlight}</mark>
                      {after}
                    </p>
                    <div className="mt-3 space-y-3">
                      {pageFillers(page, 2).map((t, i) => (
                        <p key={i} className="text-[12px] leading-6 text-neutral-600">
                          {t}
                        </p>
                      ))}
                    </div>
                  </>
                );
              })()}
              <p className="mt-6 border-t border-neutral-100 pt-2 text-right text-[10px] tabular-nums text-neutral-300">
                - {page} -
              </p>
            </div>

            {/* 本页关联知识点 */}
            {pagePoints.length ? (
              <div className="mt-3 px-1">
                <p className="text-[10px] text-neutral-400">本页知识点</p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {pagePoints.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenPoint(p.id)}
                      className="rounded-md bg-white px-2 py-1 text-[11px] text-neutral-600 shadow-[0_1px_2px_#0000000a] transition-colors duration-300 hover:text-neutral-900"
                    >
                      {p.title}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="mx-auto flex min-h-full w-full max-w-[640px] flex-col">
            {/* PPTX 幻灯：16:9 卡 + 页码缩略条 */}
            {slides[page - 1] ? (
              <div className="aspect-video w-full shrink-0 rounded-xl border border-neutral-200 bg-white p-6 shadow-[0_1px_2px_#00000008]">
                <h3 className="text-[17px] font-semibold leading-7 tracking-[-0.01em] text-[#171717]">
                  {slides[page - 1].title}
                </h3>
                <ul className="mt-4 space-y-2.5">
                  {slides[page - 1].bullets.map((b) => (
                    <li key={b} className="flex items-start gap-2.5 text-[12.5px] leading-6 text-neutral-600">
                      <span className="mt-[9px] h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                      {b}
                    </li>
                  ))}
                </ul>
                <p className="mt-5 text-right text-[10px] tabular-nums text-neutral-300">{page}</p>
              </div>
            ) : null}
            <div className="scrollbar-hide mt-3 flex shrink-0 items-center gap-1 overflow-x-auto pb-1">
              {slides.map((s, i) => (
                <button
                  key={i}
                  type="button"
                  title={s.title}
                  onClick={() => jump(i + 1)}
                  className={cn(
                    "flex h-8 min-w-8 shrink-0 items-center justify-center rounded-md border px-1.5 text-[11px] tabular-nums transition-colors duration-300",
                    i + 1 === page
                      ? "border-neutral-900 bg-neutral-900 text-white"
                      : "border-neutral-200 bg-white text-neutral-400 hover:text-neutral-700",
                  )}
                >
                  {i + 1}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* 划选浮条：AI 解读入口 */}
      {pick
        ? createPortal(
            <div
              className="fixed z-[80] flex -translate-x-1/2 items-center rounded-lg border border-border-subtle bg-white px-1 py-1 shadow-md"
              style={{ left: pick.x, top: pick.y }}
              onMouseDown={(e) => e.preventDefault()}
            >
              <button
                onClick={interpret}
                className="flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[11px] text-content-default transition-colors hover:bg-neutral-100"
              >
                <MessageSquareText size={12} />
                AI 解读
              </button>
            </div>,
            document.body,
          )
        : null}

      {/* 解读小卡：头像 + 短解读，可转完整问答 */}
      {interp
        ? createPortal(
            <div
              className="fixed z-[80] w-[340px] rounded-xl border border-border-subtle bg-white p-3 shadow-[0_8px_28px_#0000001f]"
              style={{ left: Math.min(Math.max(interp.x - 170, 12), window.innerWidth - 352), top: interp.y }}
            >
              <div className="flex gap-2.5">
                <BotAvatar size={22} />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 rounded-lg bg-neutral-50 px-2 py-1.5 text-[10px] leading-4 text-neutral-400">
                    「{interp.quote}」
                  </p>
                  <p className="mt-2 text-[12px] leading-5 text-[#262626]">{interp.reply}</p>
                </div>
              </div>
              <div className="mt-2.5 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onAskFull(interp.quote);
                    setInterp(null);
                  }}
                  className="inline-flex items-center gap-1 rounded-md bg-neutral-900 px-2 py-1 text-[10px] font-medium text-white transition-colors duration-300 hover:bg-neutral-800"
                >
                  <CornerDownLeft className="h-3 w-3" />
                  转入问答
                </button>
                <button
                  type="button"
                  onClick={() => setInterp(null)}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-md text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-700"
                  aria-label="关闭"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
                <span className="ml-auto inline-flex items-center gap-1 text-[10px] tabular-nums text-neutral-300">
                  P.{page}
                </span>
              </div>
            </div>,
            document.body,
          )
        : null}
    </aside>
  );
}
