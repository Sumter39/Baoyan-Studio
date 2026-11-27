"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Tip, TooltipProvider } from "@/components/ui/tooltip";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { Avatar, Body, TIME_GAP_MIN, type Att, type MailMsg } from "@/components/mail-body";
import type { AdvisorRow } from "@/lib/advisors";
import { formatChatTime } from "@/lib/utils";
import { cn } from "@/lib/utils";

/**
 * 对话流：浅灰聊天区，气泡按日分组；overscroll-contain 挡住滚动链，滚到头不会带动外层页面
 * （细滚动条走全局规则）；引用条跳回原信的滚动与高亮也归这里管。
 */
export function MailThread({
  advisor,
  mails,
  hasAccount,
  onOpenBind,
  onPreviewAtt,
}: {
  advisor: AdvisorRow;
  mails: MailMsg[] | null;
  hasAccount: boolean | null;
  onOpenBind: () => void;
  onPreviewAtt: (att: { mailId: number; index: number; name: string; ext: string; size: number } | null) => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 引用条跳回原信后短暂高亮的气泡 */
  const [flashId, setFlashId] = useState<number | null>(null);
  const flashTimer = useRef<number | null>(null);

  // 新消息到达时贴底（等两帧，折叠截断与字体布局稳定后再量 scrollHeight）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !mails) return;
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        el.scrollTop = el.scrollHeight;
      }),
    );
  }, [mails]);

  // messageId → 本地 id，用于 Re: 引用条定位原信
  const byMid = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of mails ?? []) if (m.messageId) map.set(m.messageId, m.id);
    return map;
  }, [mails]);

  /** 找被引用的原信：优先 inReplyTo（Message-ID），退化为同主题（去掉 Re:/Fwd:/回复：/转发： 前缀）且更早的一封 */
  const findQuoteTarget = (m: MailMsg): number | null => {
    if (m.inReplyTo && byMid.has(m.inReplyTo)) return byMid.get(m.inReplyTo)!;
    const base = m.subject
      .replace(/^\s*(?:回复\s*[：:]|转发\s*[：:]|Re(\[\d+\])?\s*[:：]\s*|Fwd(\[\d+\])?\s*[:：]\s*)/i, "")
      .trim();
    if (!base || !mails) return null;
    for (let i = mails.length - 1; i >= 0; i--) {
      const c = mails[i];
      if (c.id !== m.id && c.sentAt < m.sentAt && c.subject.trim() === base) return c.id;
    }
    return null;
  };

  /** 引用条跳回原信：聊天区内滚动居中（不动外层页面），目标气泡柔和高亮 ~1.6s 后淡出 */
  const jumpTo = (id: number) => {
    const chat = scrollRef.current;
    const el = chat?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
    if (chat && el) {
      const cRect = chat.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      chat.scrollTo({
        top: chat.scrollTop + (eRect.top - cRect.top) - (chat.clientHeight - el.clientHeight) / 2,
        behavior: "smooth",
      });
    }
    setFlashId(id);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashId(null), 1600);
  };

  const grouped = useMemo(() => {
    if (!mails) return [];
    const out: { date: string; items: MailMsg[] }[] = [];
    for (const m of mails) {
      const date = m.sentAt.slice(0, 10);
      const last = out[out.length - 1];
      if (last?.date === date) last.items.push(m);
      else out.push({ date, items: [m] });
    }
    return out;
  }, [mails]);

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-bg-subtle px-5 pb-8 pt-4">
      {hasAccount === false && !mails?.length ? (
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-200 bg-white px-3 py-6 text-center">
          <span className="text-[12.5px] text-neutral-500">绑定邮箱后，往来套磁信自动归到导师名下</span>
          <button
            onClick={onOpenBind}
            className="h-8 rounded-md bg-neutral-900 px-3 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800"
          >
            去绑定
          </button>
        </div>
      ) : mails === null ? (
        <div className="flex justify-center py-8">
          <Loader2 size={16} className="animate-spin text-neutral-300" />
        </div>
      ) : mails.length === 0 ? (
        <div className="flex flex-col items-center gap-1.5 py-8 text-center">
          <span className="text-[12.5px] text-neutral-400">
            {advisor.email ? "还没有和这位导师的往来" : "先给这位导师补上邮箱"}
          </span>
        </div>
      ) : (
        <div className="flex flex-col gap-7">
          {grouped.map((g) => (
            <div key={g.date} className="flex flex-col gap-5">
              {g.items.map((m, mi) => {
                const atts: Att[] = JSON.parse(m.attachments || "[]");
                const out = m.direction === "out";
                const newDay = mi === 0;
                // 同一往来的 Re: 主题不逐条重复，只在主题变化时显示
                const prevSubject = mi > 0 ? g.items[mi - 1].subject : null;
                const showSubject = m.subject && m.subject !== prevSubject;
                // 时间行：换日必显；同日内距上一条超过 3 分钟也显（微信式），非今天/昨天带具体日期
                const prevMail = mi > 0 ? g.items[mi - 1] : null;
                const gapMin = prevMail
                  ? (new Date(m.sentAt).getTime() - new Date(prevMail.sentAt).getTime()) / 60000
                  : Infinity;
                const showTime = newDay || gapMin >= TIME_GAP_MIN;
                const quoteTarget = findQuoteTarget(m);
                // 引用条署名：被引用的是哪一方（找不到原信时按气泡方向的对面推断）
                const quoteName = quoteTarget
                  ? mails?.find((x) => x.id === quoteTarget)?.direction === "out"
                    ? "我"
                    : advisor.name
                  : out
                    ? advisor.name
                    : "我";
                return (
                  <div key={m.id} data-mid={m.id} className="flex flex-col gap-1.5 scroll-mt-2">
                    {/* 居中时间戳：微信式（今天显时刻 / 昨天带「昨天」 / 更早带具体日期） */}
                    {showTime ? (
                      <div className="text-center text-[10.5px] text-neutral-400">{formatChatTime(m.sentAt)}</div>
                    ) : null}
                    <div className={cn("flex items-start gap-2.5", out ? "flex-row-reverse" : "flex-row")}>
                      <Avatar name={advisor.name} self={out} />
                      <div className={cn("flex max-w-[560px] flex-col", out ? "items-end" : "items-start")}>
                        {out ? null : <span className="mb-0.5 text-[10.5px] text-neutral-400">{advisor.name}</span>}
                        <div
                          className={cn(
                            "rounded-lg px-3 py-2",
                            out
                              ? "rounded-tr-sm bg-[#c9e1fc] text-content-default"
                              : "rounded-tl-sm border border-black/[0.06] bg-white text-content-default",
                            // 引用条跳回原信的高亮：一圈柔和尘蓝光晕，1.6s 后自然淡出
                            flashId === m.id && "ring-2 ring-[#8ab6ee] shadow-[0_0_0_5px_rgba(150,190,240,0.3)]",
                          )}
                        >
                          {showSubject ? (
                            <div className="mb-1 text-[11px] font-medium text-content-muted">{m.subject}</div>
                          ) : null}
                          {m.body || m.html ? (
                            <Body
                              text={m.body}
                              html={m.html?.trim() ? m.html : undefined}
                              out={out}
                              quoteName={quoteName}
                              quoteTarget={quoteTarget}
                              onOpen={jumpTo}
                            />
                          ) : null}
                          {atts.length > 0 ? (
                            <TooltipProvider>
                              <div className="mt-1.5 flex flex-col gap-1">
                                {atts.map((a, i) => (
                                  <OverflowTip key={i} label={a.name} side="top" sideOffset={8}>
                                    {(ref) => (
                                      <div
                                        className={cn(
                                          "flex items-center gap-1 rounded-md text-[11.5px] transition-opacity",
                                          out ? "bg-white/70" : "bg-bg-muted",
                                        )}
                                      >
                                        <button
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            onPreviewAtt({
                                              mailId: m.id,
                                              index: i,
                                              name: a.name,
                                              ext: a.ext,
                                              size: a.size,
                                            });
                                          }}
                                          aria-label="预览"
                                          className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-black/[0.04]"
                                        >
                                          <FileTypeIcon ext={a.ext} size={13} className="shrink-0" />
                                          <span ref={ref} className="max-w-[220px] truncate text-content-default">
                                            {a.name}
                                          </span>
                                          <span className="shrink-0 text-[10px] text-content-muted">
                                            {Math.max(1, Math.round(a.size / 1024))} KB
                                          </span>
                                        </button>
                                        <Tip label="下载">
                                          <a
                                            href={`/api/mail/attachment?id=${m.id}&i=${i}&dl=1`}
                                            onClick={(e) => e.stopPropagation()}
                                            className="flex size-6 shrink-0 items-center justify-center rounded text-content-subtle transition-colors hover:bg-black/[0.06] hover:text-content-emphasis"
                                          >
                                            <Download size={11} />
                                          </a>
                                        </Tip>
                                      </div>
                                    )}
                                  </OverflowTip>
                                ))}
                              </div>
                            </TooltipProvider>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
