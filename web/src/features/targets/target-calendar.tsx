"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowRight,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { TargetRow } from "@/features/targets/target-rows";
import { STAGE_BAR, schoolBarTone, statusTone, type BarTone } from "@/lib/targets";
import { Popover } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

type EvMajor = { name: string; status: string };

type Ev = {
  targetId: number;
  school: string;
  channel: string;
  majors: EvMajor[];
  /** 只看当天截止的这几个专业得出的结论色，与院校卡片同一套规则 */
  tone: BarTone;
};

/** 标签配色：绿=已优营、黄=候补、红=当天这批专业全部没戏、蓝=还在等结果 */
const CHIP_TONE: Record<BarTone, string> = {
  emerald: "bg-emerald-50 text-emerald-700 hover:bg-emerald-100",
  amber: "bg-amber-50 text-amber-700 hover:bg-amber-100",
  red: "bg-red-50 text-red-700 hover:bg-red-100",
  blue: "bg-blue-50 text-blue-700 hover:bg-blue-100",
};

/** 顶部图例：与 CHIP_TONE 同色 */
const LEGEND: { tone: BarTone; label: string }[] = [
  { tone: "blue", label: "进行中" },
  { tone: "emerald", label: "优营" },
  { tone: "amber", label: "候补" },
  { tone: "red", label: "未通过" },
];

const LEGEND_DOT: Record<BarTone, string> = {
  emerald: "bg-emerald-500",
  amber: "bg-amber-400",
  red: "bg-red-400",
  blue: "bg-blue-400",
};

const WEEK = ["一", "二", "三", "四", "五", "六", "日"];

const pad = (n: number) => String(n).padStart(2, "0");
const ymKey = (y: number, m: number) => `${y}-${pad(m + 1)}`;

/** 申请日历：把每所学校的报名截止自动摆到月历上 */
export function TargetCalendar({ targets }: { targets: TargetRow[] }) {
  const today = new Date();
  const todayKey = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;

  // 同一天同一所学校的多个专业合成一条，避免日历里出现重复校名。
  // 颜色只由「这一天截止的这几个专业」决定：同校其它日期的专业不参与。
  const events = useMemo(() => {
    const map = new Map<string, Ev[]>();
    for (const t of targets) {
      const byDate = new Map<string, EvMajor[]>();
      for (const m of t.majors) {
        if (!m.applyAt) continue;
        const list = byDate.get(m.applyAt) ?? [];
        list.push({ name: m.majorName || m.college || "未命名专业", status: m.status });
        byDate.set(m.applyAt, list);
      }
      for (const [date, majors] of byDate) {
        const list = map.get(date) ?? [];
        list.push({
          targetId: t.id,
          school: t.school || "未命名",
          channel: t.channel,
          majors,
          tone: schoolBarTone(majors),
        });
        map.set(date, list);
      }
    }
    return map;
  }, [targets]);

  // 每个月有几所学校截止：月份选择器只对这些月份开放
  const monthCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const [date, list] of events) {
      const k = date.slice(0, 7);
      map.set(k, (map.get(k) ?? 0) + list.length);
    }
    return map;
  }, [events]);

  const monthKeys = useMemo(() => [...monthCounts.keys()].sort(), [monthCounts]);
  const minYm = monthKeys[0] ?? "";
  const maxYm = monthKeys[monthKeys.length - 1] ?? "";
  // 年份列始终给出来（只有一年也显示），并把当前年并进范围，避免数据都在往年时选不到今年
  const nowYear = today.getFullYear();
  const years = useMemo(() => {
    const set = new Set<number>([nowYear]);
    if (minYm) set.add(Number(minYm.slice(0, 4)));
    if (maxYm) set.add(Number(maxYm.slice(0, 4)));
    return [...set].sort((a, b) => a - b);
  }, [minYm, maxYm, nowYear]);

  // 本月没有安排时，落到最近一个有截止的月份（先看未来，再看过去），
  // 否则打开总览只会看到一张空月历
  const [ym, setYm] = useState(() => {
    const base = { y: today.getFullYear(), m: today.getMonth() };
    const cur = ymKey(base.y, base.m);
    if (monthKeys.length === 0 || monthCounts.has(cur)) return base;
    const pick = monthKeys.find((k) => k > cur) ?? monthKeys[monthKeys.length - 1];
    const [y, mm] = pick.split("-").map(Number);
    return { y, m: mm - 1 };
  });
  // 首次渲染不播切月动画，只记切月方向
  const [monthAnim, setMonthAnim] = useState<"" | "next" | "prev">("");

  // 6 行 × 7 列，周一开头
  const first = new Date(ym.y, ym.m, 1);
  const startOffset = (first.getDay() + 6) % 7;
  const daysInMonth = new Date(ym.y, ym.m + 1, 0).getDate();
  const cells: (number | null)[] = [
    ...Array.from({ length: startOffset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ];
  while (cells.length % 7 !== 0) cells.push(null);

  /** 切月：按目标月份在前还是在后决定正文从哪侧淡入 */
  const goTo = (y: number, m: number) => {
    setMonthAnim(y * 12 + m > ym.y * 12 + ym.m ? "next" : "prev");
    setYm({ y, m });
    // 旧月份标签已经卸载，留着浮卡会悬在新网格上显示过期内容
    setHover(null);
  };

  const shift = (delta: number) => {
    const d = new Date(ym.y, ym.m + delta, 1);
    goTo(d.getFullYear(), d.getMonth());
  };

  const monthCount = monthCounts.get(ymKey(ym.y, ym.m)) ?? 0;

  // 悬停信息卡：坐标相对日历卡片，避免被网格的 overflow 裁掉
  const cardRef = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<{ ev: Ev; date: string; x: number; y: number; ox: number } | null>(null);

  const showHover = (el: HTMLElement, ev: Ev, date: string) => {
    const cr = cardRef.current?.getBoundingClientRect();
    if (!cr) return;
    const r = el.getBoundingClientRect();
    const W = 248;
    const x = Math.min(Math.max(r.left - cr.left - 8, 4), Math.max(cr.width - W - 4, 4));
    // 增长原点对准芯片，浮卡从它所在的位置长出来
    const ox = Math.min(Math.max(r.left - cr.left - x, 8), W - 8);
    setHover({ ev, date, x, y: r.bottom - cr.top + 6, ox });
  };

  return (
    <div
      ref={cardRef}
      className="@container relative flex min-h-0 flex-1 flex-col gap-3 rounded-xl border border-border-subtle bg-white p-4"
    >
      <div className="flex shrink-0 items-center gap-2">
        <button
          onClick={() => shift(-1)}
          aria-label="上个月"
          disabled={ymKey(ym.y, ym.m) <= minYm}
          className="flex size-8 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 disabled:cursor-not-allowed disabled:text-neutral-300 disabled:hover:bg-transparent"
        >
          <ChevronLeft size={16} />
        </button>
        <Popover
          align="left"
          title="选择月份"
          summary={
            <span className="flex items-center gap-1 text-[14px] font-semibold text-content-emphasis">
              {/* 月份占两格宽：9 月 / 10 月切换时标题宽度不变 */}
              <span className="whitespace-nowrap tabular-nums">
                {ym.y} 年{" "}
                <span className="inline-block w-[2ch] text-right">{ym.m + 1}</span>{" "}
                月
              </span>
              <ChevronDown size={13} className="text-neutral-400" />
            </span>
          }
          summaryClass="flex items-center rounded-md px-1.5 py-1 transition-colors hover:bg-neutral-100"
          panelClass="p-2"
        >
          {(close) => (
            <MonthPicker
              years={years}
              year={ym.y}
              current={ymKey(ym.y, ym.m)}
              todayKey={ymKey(today.getFullYear(), today.getMonth())}
              counts={monthCounts}
              onPick={(y, m) => {
                goTo(y, m);
                close();
              }}
            />
          )}
        </Popover>
        <button
          onClick={() => shift(1)}
          aria-label="下个月"
          className="flex size-8 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100"
        >
          <ChevronRight size={16} />
        </button>
        <button
          onClick={() => goTo(today.getFullYear(), today.getMonth())}
          className="ml-1 rounded-md px-2 py-1 text-[11px] text-neutral-500 transition-colors hover:bg-neutral-100"
        >
          回到本月
        </button>
        <span className="ml-auto flex items-center gap-3 text-[11px] text-neutral-400">
          <span className="hidden items-center gap-2.5 @min-[860px]:flex">
            {LEGEND.map((l) => (
              <span key={l.tone} className="flex items-center gap-1">
                <span className={cn("size-1.5 rounded-full", LEGEND_DOT[l.tone])} />
                {l.label}
              </span>
            ))}
          </span>
          <span className="tabular-nums">{monthCount} 所</span>
        </span>
      </div>

      {events.size === 0 ? (
        <Link
          href="/targets/pre"
          className="flex shrink-0 items-center gap-2 rounded-lg border border-amber-100 bg-amber-50/60 px-2.5 py-1.5 text-[11px] text-amber-800"
        >
          <CalendarDays size={12} className="shrink-0 text-amber-500" />
          还没有专业填报名截止
          <span className="ml-auto flex shrink-0 items-center gap-0.5 font-medium text-amber-700">
            去填 <ArrowRight size={10} />
          </span>
        </Link>
      ) : null}

      <div
        key={`${ym.y}-${ym.m}`}
        className={cn(
          "grid min-h-0 flex-1 grid-cols-7 gap-px overflow-hidden rounded-lg border border-border-subtle bg-border-subtle",
          monthAnim === "next" && "month-in-next",
          monthAnim === "prev" && "month-in-prev",
        )}
        style={{ gridTemplateRows: `auto repeat(${cells.length / 7}, minmax(0, 1fr))` }}
      >
        {WEEK.map((w) => (
          <div key={w} className="bg-neutral-50 py-1.5 text-center text-[11px] text-neutral-400">
            {w}
          </div>
        ))}
        {cells.map((d, i) => {
          if (d === null) return <div key={`e${i}`} className="h-full min-h-0 overflow-hidden bg-white" />;
          const key = `${ym.y}-${pad(ym.m + 1)}-${pad(d)}`;
          const list = events.get(key) ?? [];
          const isToday = key === todayKey;
          return (
            <div
              key={key}
              className={cn(
                "flex h-full min-h-0 flex-col gap-1 overflow-hidden bg-white p-1.5 @min-[860px]:flex-row @min-[860px]:items-start @min-[860px]:gap-1.5",
                isToday && "bg-blue-50/40 ring-1 ring-inset ring-blue-300",
              )}
            >
              {/* 够宽时日期靠左单独成列，校名逐行排在同一左边缘；太窄则日期回到上方，校名独占整格 */}
              <span
                className={cn(
                  "text-[11px] leading-[16px] tabular-nums @min-[860px]:w-4 @min-[860px]:shrink-0",
                  isToday ? "font-semibold text-blue-600" : "text-neutral-400",
                )}
              >
                {d}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-1">
                {list.map((ev) => (
                  <Link
                    key={ev.targetId}
                    href={`/targets/${ev.targetId}`}
                    onMouseEnter={(e) => showHover(e.currentTarget, ev, key)}
                    onMouseLeave={() => setHover(null)}
                    onFocus={(e) => showHover(e.currentTarget, ev, key)}
                    onBlur={() => setHover(null)}
                    className={cn(
                      "calendar-chip w-fit max-w-full rounded-md px-1.5 py-0.5 text-[11px] leading-[16px] transition-[background-color,translate] duration-[180ms] ease-out hover:-translate-y-px",
                      CHIP_TONE[ev.tone],
                    )}
                  >
                    <span className="line-clamp-2 @max-[860px]:line-clamp-3">{ev.school}</span>
                  </Link>
                ))}
              </div>
            </div>
          );
        })}
      </div>

      {hover ? <HoverCard hover={hover} todayKey={todayKey} /> : null}
    </div>
  );
}

/** 月份快捷选择：只有填过截止的月份可点，有安排的月份用浅灰底高亮 */
function MonthPicker({
  years,
  year,
  current,
  todayKey,
  counts,
  onPick,
}: {
  years: number[];
  year: number;
  current: string;
  todayKey: string;
  counts: Map<string, number>;
  onPick: (y: number, m: number) => void;
}) {
  const [pickYear, setPickYear] = useState(year);

  return (
    <div className="flex gap-1.5">
      <div className="flex max-h-[184px] w-14 shrink-0 flex-col gap-0.5 overflow-y-auto pr-1">
        {years.map((y) => (
          <button
            key={y}
            onClick={() => setPickYear(y)}
            className={cn(
              "shrink-0 rounded px-1 py-1.5 text-[12px] tabular-nums transition-colors",
              y === pickYear
                ? "bg-neutral-900 font-medium text-white"
                : "text-neutral-600 hover:bg-neutral-100",
            )}
          >
            {y}
          </button>
        ))}
      </div>

      <div className="grid grid-cols-[repeat(3,3.5rem)] gap-1">
        {Array.from({ length: 12 }, (_, m) => {
          const key = `${pickYear}-${pad(m + 1)}`;
          const n = counts.get(key) ?? 0;
          const disabled = n === 0;
          const selected = key === current;
          const isThisMonth = key === todayKey;
          return (
            <button
              key={m}
              disabled={disabled}
              onClick={() => onPick(pickYear, m)}
              className={cn(
                "h-8 w-full rounded-md text-[12px] tabular-nums transition-colors duration-300 ease-out",
                disabled && "cursor-not-allowed text-neutral-300",
                !disabled && !selected && "bg-neutral-100 font-medium text-neutral-700 hover:bg-neutral-200",
                selected && "bg-neutral-900 font-medium text-white",
                isThisMonth && !selected && !disabled && "ring-1 ring-inset ring-blue-300",
              )}
            >
              {m + 1} 月
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** 悬停信息卡：学校 / 批次 / 当天截止的专业 / 日期 + 剩余天数 */
function HoverCard({
  hover,
  todayKey,
}: {
  hover: { ev: Ev; date: string; x: number; y: number; ox: number };
  todayKey: string;
}) {
  const { ev, date } = hover;
  const days = Math.round(
    (Date.parse(`${date}T23:59:59`) - Date.parse(`${todayKey}T00:00:00`)) / 86_400_000,
  );
  const [y, m, d] = date.split("-");

  return (
    <div
      className="pointer-events-none absolute left-0 top-0 z-30 w-[248px] transition-transform duration-[120ms] ease-[cubic-bezier(0.22,1,0.36,1)]"
      style={{ transform: `translate(${hover.x}px, ${hover.y}px)` }}
    >
      <div
        className="calendar-hover-in rounded-xl border border-border-subtle bg-white p-3 shadow-[0_12px_32px_-8px_#00000026]"
        style={{ transformOrigin: `${hover.ox}px 0` }}
      >
      <div className="flex items-start gap-2">
        <span className="min-w-0 flex-1 text-[13px] font-semibold text-content-emphasis">
          {ev.school}
        </span>
        <span className="shrink-0 rounded border border-border-subtle bg-neutral-50 px-1.5 py-0.5 text-[10px] text-neutral-500">
          {ev.channel}
        </span>
      </div>
      <div className="mt-1.5 flex flex-col gap-0.5">
        {ev.majors.map((mj, i) => (
          <span key={i} className="flex items-start gap-1 text-[11px] leading-4 text-neutral-600">
            <span
              className={cn(
                "mt-1.5 size-1 shrink-0 rounded-full",
                STAGE_BAR[statusTone(mj.status)] ?? "bg-neutral-300",
              )}
            />
            <span className="min-w-0 flex-1">{mj.name}</span>
            <span className="shrink-0 text-[10px] text-neutral-400">{mj.status}</span>
          </span>
        ))}
      </div>
      <div className="mt-2 flex items-center justify-between border-t border-neutral-100 pt-2 text-[11px]">
        <span className="text-neutral-400">报名截止</span>
        <span className="flex items-baseline gap-1.5">
          <span className="font-medium tabular-nums text-content-emphasis">
            {y}/{m}/{d}
          </span>
          <span className={cn("tabular-nums", days < 0 ? "text-neutral-400" : "text-amber-600")}>
            {days < 0 ? `已过 ${-days} 天` : days === 0 ? "今天" : `还剩 ${days} 天`}
          </span>
        </span>
      </div>
      </div>
    </div>
  );
}
