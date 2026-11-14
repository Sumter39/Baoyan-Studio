"use client";

/**
 * 事实锁：普通界面的溯源提示行 + 管理弹窗（交互定稿出自 /fact-lock-test 测试页）。
 * 提示行=内容簇可点（hover 盾牌动效）；弹窗=未确认/手动确认双栏 + 右侧全文卡；确认/撤销只在弹窗内生效。
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Search, ShieldCheck, ShieldX, Undo2, X } from "lucide-react";
import { PulseIcon } from "@/components/icons";
import { unknownNumbers } from "@/lib/statement";
import { cn } from "@/lib/utils";

/** 数字在正文中的上下文摘录（前后各取约 12 字） */
function excerptOf(body: string, num: string): { before: string; after: string; hit: boolean } {
  const idx = body.indexOf(num);
  if (idx < 0) return { before: "", after: "", hit: false };
  const start = Math.max(0, idx - 12);
  const end = Math.min(body.length, idx + num.length + 12);
  return {
    before: (start > 0 ? "…" : "") + body.slice(start, idx),
    after: body.slice(idx + num.length, end) + (end < body.length ? "…" : ""),
    hit: true,
  };
}

/** 全文按目标数字切片：字符串=普通文本，{num}=高亮位 */
function splitBodyByNum(body: string, num: string): (string | { num: string })[] {
  const parts: (string | { num: string })[] = [];
  let i = 0;
  for (;;) {
    const idx = body.indexOf(num, i);
    if (idx < 0) {
      parts.push(body.slice(i));
      break;
    }
    if (idx > i) parts.push(body.slice(i, idx));
    parts.push({ num });
    i = idx + num.length;
  }
  return parts;
}

export function FactLock({
  body,
  factsText,
  approved,
  onApprove,
  onUndo,
}: {
  body: string;
  factsText: string;
  approved: string[];
  onApprove: (n: string) => void;
  onUndo: (n: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [viewNum, setViewNum] = useState<string | null>(null);
  const [stripHover, setStripHover] = useState(false);
  const paneRef = useRef<HTMLDivElement | null>(null);

  const pending = useMemo(
    () => (body.trim() ? unknownNumbers(body, factsText).filter((n) => !approved.includes(n)) : []),
    [body, factsText, approved],
  );

  // 正文卡打开/切换目标数字时，首帧绘制前瞬时定位到高亮位（无滚动动画）
  useLayoutEffect(() => {
    if (!viewNum) return;
    paneRef.current?.querySelector("[data-hl]")?.scrollIntoView({ block: "center" });
  }, [viewNum]);

  // Esc 关闭弹窗
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!body.trim()) return null;

  const q = query.trim();
  const pendShow = pending.filter((n) => !q || n.includes(q));
  const confShow = approved.filter((a) => !q || a.includes(q));

  return (
    <>
      {/* 提示行：点击区=内容簇实际边界；hover 盾牌 pop+重绘、宽高定格放大 */}
      <div className="mx-auto mt-2 w-full max-w-[880px]">
        <div
          role="button"
          onClick={() => setOpen(true)}
          onMouseEnter={() => setStripHover(true)}
          onMouseLeave={() => setStripHover(false)}
          title="打开事实锁管理"
          className="group flex w-fit min-h-[30px] cursor-pointer flex-wrap items-center gap-1.5 py-2 text-[11px]"
        >
          {/* 整颗 svg 的 CSS 缩放会被合成器栅格化发虚；放大走宽高、动效走 SVG 路径级，都是矢量重绘 */}
          <span className="grid size-[15px] shrink-0 place-items-center">
            <PulseIcon
              icon={pending.length ? ShieldX : ShieldCheck}
              data-hovered={stripHover}
              className={cn(
                "size-3 transition-[width,height] duration-300 ease-out group-hover:size-[15px]",
                pending.length ? "text-red-500" : "text-emerald-600",
              )}
              animate={(svg) => {
                const paths = svg.querySelectorAll("path");
                const shield = paths[0];
                if (!shield) return [];
                shield.style.setProperty("transform-box", "fill-box");
                shield.style.setProperty("transform-origin", "center");
                const pop = shield.animate(
                  [
                    { transform: "scale(1)" },
                    { transform: "scale(1.22)", offset: 0.4 },
                    { transform: "scale(1)" },
                  ],
                  { duration: 400, easing: "ease-out" },
                );
                const anims: Animation[] = [pop];
                if (paths[1] && paths[2]) {
                  // 红色 ×：两笔交叉线先后画出
                  [paths[1], paths[2]].forEach((stroke, i) => {
                    const L = stroke.getTotalLength();
                    stroke.style.strokeDasharray = `${L} ${L}`;
                    const draw = stroke.animate(
                      [{ strokeDashoffset: L }, { strokeDashoffset: 0 }],
                      { duration: 160, delay: 40 + i * 60, easing: "ease-out", fill: "backwards" },
                    );
                    draw.onfinish = () => {
                      stroke.style.strokeDasharray = "";
                    };
                    anims.push(draw);
                  });
                } else if (paths[1]) {
                  // 绿色对勾：快速重绘
                  const check = paths[1];
                  const L = check.getTotalLength();
                  check.style.strokeDasharray = `${L} ${L}`;
                  const draw = check.animate(
                    [{ strokeDashoffset: L }, { strokeDashoffset: 0 }],
                    { duration: 160, delay: 40, easing: "ease-out", fill: "backwards" },
                  );
                  draw.onfinish = () => {
                    check.style.strokeDasharray = "";
                  };
                  anims.push(draw);
                }
                return anims;
              }}
            />
          </span>
          {pending.length ? (
            <>
              <span className="font-medium text-red-600">事实锁 · {pending.length} 个未溯源数字：</span>
              {pending.map((n) => (
                <span key={n} className="rounded border border-red-200 bg-red-50 px-1.5 text-red-600">
                  {n}
                </span>
              ))}
            </>
          ) : (
            <span className="text-emerald-700">事实锁 · 正文中的数字均已溯源</span>
          )}
        </div>
      </div>

      {/* 管理弹窗：三列全定宽（278/278/364=976），开合任何时刻零重排 */}
      {open
        ? createPortal(
            <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true">
              <div className="absolute inset-0 bg-black/25" onClick={() => setOpen(false)} style={{ animation: "fade-in 160ms ease-out" }} />
              <div
                className={cn(
                  "relative flex h-[400px] max-h-[80dvh] w-full flex-col overflow-hidden rounded-xl bg-white shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)] transition-[max-width] duration-300 ease-out",
                  viewNum ? "max-w-[976px]" : "max-w-[600px]",
                )}
                style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
              >
                {/* 头部：标题 + 搜索 + 关闭 */}
                <header className="flex items-center gap-2 border-b border-border-subtle px-4 pb-3 pt-4">
                  <span className="shrink-0 text-[14px] font-semibold text-content-emphasis">事实锁</span>
                  <div className="relative ml-1 min-w-0 flex-1">
                    <Search size={13} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-neutral-300" />
                    <input
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder="搜索数字"
                      className="h-8 w-full rounded-lg border border-border-subtle bg-white pl-7 pr-2 text-[12px] text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400"
                    />
                  </div>
                  <button
                    onClick={() => setOpen(false)}
                    className="ml-1 flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
                  >
                    <X size={15} />
                  </button>
                </header>

                <div className={cn("grid min-h-0 flex-1 gap-3 bg-neutral-50 px-4 py-3", viewNum ? "grid-cols-[278px_278px_364px]" : "grid-cols-[278px_278px]")}>
                  {/* 左栏：未确认（只列自动检出的未溯源数字） */}
                  <section className="flex min-h-0 flex-col rounded-xl border border-border-subtle bg-white p-2">
                    <div className="flex items-center gap-1.5 px-1 pb-1.5">
                      <span className="size-1.5 rounded-full bg-red-500" />
                      <span className="text-[11px] font-medium text-red-600">未确认</span>
                      <span className="ml-auto text-[10px] tabular-nums text-neutral-300">{pending.length}</span>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                      {pendShow.length ? (
                        pendShow.map((n) => {
                          const ex = excerptOf(body, n);
                          return (
                            <div
                              key={n}
                              className={cn(
                                "grid grid-cols-[52px_minmax(0,1fr)_24px] items-center gap-2 rounded-md px-1.5 py-1.5 transition-colors duration-300 ease-out",
                                viewNum === n && "bg-red-50",
                              )}
                            >
                              <span className="font-mono text-[12.5px] tabular-nums text-content-emphasis">{n}</span>
                              {ex.hit ? (
                                <span
                                  data-excerpt={n}
                                  onClick={() => setViewNum((cur) => (cur === n ? null : n))}
                                  title="查看全文"
                                  data-tt-side="bottom"
                                  className="min-w-0 cursor-pointer text-[11px] leading-[1.45] text-neutral-400 line-clamp-2 transition-colors duration-300 ease-out hover:text-neutral-600"
                                >
                                  {ex.before}
                                  <span className="font-medium text-red-600">{n}</span>
                                  {ex.after}
                                </span>
                              ) : (
                                <span className="min-w-0 text-[11px] leading-[1.45] text-neutral-300 line-clamp-2">不在当前正文中</span>
                              )}
                              <button
                                onClick={() => onApprove(n)}
                                title="认可"
                                data-tt-side="bottom"
                                className="flex size-6 items-center justify-center rounded-md text-emerald-600 transition-colors duration-300 ease-out hover:bg-emerald-50"
                              >
                                <Check size={14} />
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <div className="flex flex-1 items-center justify-center gap-1.5 text-[12px] text-neutral-400">
                          {q ? (
                            "无匹配"
                          ) : (
                            <>
                              <ShieldCheck size={12} className="text-emerald-600" />
                              <span className="text-emerald-700">均已溯源</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </section>

                  {/* 右栏：手动确认（同样给上下文，高亮转绿） */}
                  <section className="flex min-h-0 flex-col rounded-xl border border-border-subtle bg-white p-2">
                    <div className="flex items-center gap-1.5 px-1 pb-1.5">
                      <span className="size-1.5 rounded-full bg-emerald-600" />
                      <span className="text-[11px] font-medium text-emerald-700">手动确认</span>
                      <span className="ml-auto text-[10px] tabular-nums text-neutral-300">{approved.length}</span>
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto">
                      {confShow.length ? (
                        confShow.map((n) => {
                          const ex = excerptOf(body, n);
                          return (
                            <div
                              key={n}
                              className={cn(
                                "grid grid-cols-[52px_minmax(0,1fr)_24px] items-center gap-2 rounded-md px-1.5 py-1.5 transition-colors duration-300 ease-out",
                                viewNum === n && "bg-emerald-50",
                              )}
                            >
                              <span className="font-mono text-[12.5px] tabular-nums text-content-emphasis">{n}</span>
                              {ex.hit ? (
                                <span
                                  data-excerpt={n}
                                  onClick={() => setViewNum((cur) => (cur === n ? null : n))}
                                  title="查看全文"
                                  data-tt-side="bottom"
                                  className="min-w-0 cursor-pointer text-[11px] leading-[1.45] text-neutral-400 line-clamp-2 transition-colors duration-300 ease-out hover:text-neutral-600"
                                >
                                  {ex.before}
                                  <span className="font-medium text-emerald-600">{n}</span>
                                  {ex.after}
                                </span>
                              ) : (
                                <span className="min-w-0 text-[11px] leading-[1.45] text-neutral-300 line-clamp-2">不在当前正文中</span>
                              )}
                              <button
                                onClick={() => onUndo(n)}
                                title="撤销"
                                data-tt-side="bottom"
                                className="flex size-6 items-center justify-center rounded-md text-red-600 transition-colors duration-300 ease-out hover:bg-red-50"
                              >
                                <Undo2 size={14} />
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <div className="flex flex-1 items-center justify-center text-[12px] text-neutral-400">{q ? "无匹配" : "暂无"}</div>
                      )}
                    </div>
                  </section>

                  {/* 右侧全文卡：目标数字全部高亮并定位；× 收起钮悬浮右上角 */}
                  {viewNum ? (
                    <section
                      className="relative flex min-h-0 min-w-0 flex-col rounded-xl border border-border-subtle bg-white p-2"
                      style={{ animation: "fade-in 160ms ease-out" }}
                    >
                      <button
                        onClick={() => setViewNum(null)}
                        title="收起"
                        data-tt-side="bottom"
                        className="absolute right-1.5 top-1.5 z-10 flex size-6 items-center justify-center rounded-md bg-white/90 text-neutral-400 transition-colors duration-300 ease-out hover:bg-neutral-100 hover:text-neutral-800"
                      >
                        <X size={13} />
                      </button>
                      <div
                        ref={paneRef}
                        className="min-h-0 flex-1 overflow-y-auto px-2 py-1 text-[13px] leading-[1.8] tracking-[0.02em] whitespace-pre-wrap text-content-default"
                        style={{ fontFamily: "'Noto Serif SC', 'Songti SC', 'SimSun', serif" }}
                      >
                        {splitBodyByNum(body, viewNum).map((p, k) =>
                          typeof p === "string" ? (
                            p
                          ) : (
                            <mark
                              key={k}
                              data-hl
                              className={cn(
                                "rounded-sm px-0.5 font-medium",
                                approved.includes(viewNum) ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-600",
                              )}
                            >
                              {p.num}
                            </mark>
                          ),
                        )}
                      </div>
                    </section>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
