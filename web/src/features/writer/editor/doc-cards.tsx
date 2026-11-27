"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { Body } from "@/components/mail-body";
import { type MailPreview, type WriterAward, type WriterExp } from "@/lib/writer";
import { cn } from "@/lib/utils";

/** 行内时间戳（列表行与右栏共用） */
const mailTime = (sentAt: string) =>
  new Date(sentAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 未勾选提示行（三卡共用口径：告诉用户当前素材范围对生成的影响） */
function CardHint({ text }: { text: string }) {
  return <p className="shrink-0 px-1.5 pb-1 pt-1 text-[10.5px] leading-relaxed text-neutral-400">{text}</p>;
}

/** 勾选核对卡：往来邮件 / 经历素材 / 荣誉奖项三卡同款交互：点行向下展开详情（再点同行收起；行点击与勾选框互不干扰） */
export function CheckCard({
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
                        <div className="mx-1.5 mb-1 max-h-44 overflow-y-auto rounded-md bg-neutral-50 px-2 py-1">
                          {r.detail}
                        </div>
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
export function MailCheckCard({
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
  const revealFrames = useRef<[number, number]>([0, 0]);
  const cancelReveal = () => {
    cancelAnimationFrame(revealFrames.current[0]);
    cancelAnimationFrame(revealFrames.current[1]);
    revealFrames.current = [0, 0];
  };
  const reveal = (id: number) => {
    window.clearTimeout(closeTimer.current);
    cancelReveal();
    setOpenId(id);
    setShownId(id);
    setRevealed(false);
    // 双 rAF：先让 flex-0/opacity-0 的首帧真正上屏再翻 revealed——单 rAF 会在首帧绘制前就到终态，transition 被跳过
    revealFrames.current[0] = requestAnimationFrame(() => {
      revealFrames.current[1] = requestAnimationFrame(() => setRevealed(true));
    });
  };
  const close = () => {
    cancelReveal();
    setOpenId(null);
    setRevealed(false);
    window.clearTimeout(closeTimer.current);
    closeTimer.current = window.setTimeout(() => setShownId(null), 220);
  };
  useEffect(() => () => {
    window.clearTimeout(closeTimer.current);
    cancelAnimationFrame(revealFrames.current[0]);
    cancelAnimationFrame(revealFrames.current[1]);
  }, []);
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
                        onClick={() => (open ? close() : reveal(m.id))}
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
                            m.direction === "in"
                              ? open
                                ? "bg-white text-blue-600"
                                : "bg-blue-50 text-blue-600"
                              : "bg-neutral-200/70 text-neutral-600",
                          )}
                        >
                          {m.direction === "in" ? (advisorName ? advisorName.slice(0, 1) : "老师") : "我"}
                        </span>
                        <span
                          className={cn("min-w-0 flex-1 truncate leading-snug", open && "font-medium text-blue-700")}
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
                  <Tip label="收起">
                    <button
                      type="button"
                      onClick={close}
                      className="absolute right-1.5 top-1.5 z-10 flex size-5 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-black/5 hover:text-neutral-700"
                    >
                      <X size={12} />
                    </button>
                  </Tip>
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
export function ExpDetail({ exp }: { exp: WriterExp }) {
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
export function AwardDetail({ award }: { award: WriterAward }) {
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
