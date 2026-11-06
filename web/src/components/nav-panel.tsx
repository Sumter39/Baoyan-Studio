"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  Archive,
  ChartColumn,
  ChevronRight,
  Coins,
  FileText,
  Gauge,
  GraduationCap,
  Landmark,
  Loader2,
  Mail,
  MailPlus,
  MessagesSquare,
  ScrollText,
  Settings,
  Users,
  Waypoints,
} from "lucide-react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useLastTargetsRoute } from "@/lib/targets-route";
import {
  archiveLift,
  barsRise,
  bubblePop,
  capBob,
  coinsBounce,
  fileLines,
  gaugeSwing,
  gearTurn,
  IconFolderFile,
  IconResume,
  IconSpark,
  mailFly,
  scrollDraw,
  usersWave,
  waypointsPulse,
} from "@/components/icons";
import { anim, CHANNEL_ANIMATED, ROUTE_ICONS } from "@/components/route-icons";
import type { AreaKey } from "@/components/app-sidebar";
import {
  IconChevronsUpDown,
  IconMsgs,
  IconStore,
  IconTrophy,
  IconUser,
} from "@/components/icons";
import { FOLDERS } from "@/lib/folders";
import { MailBind } from "@/components/mail-bind";
import { cn } from "@/lib/utils";

const SchoolIcon = anim(Landmark);

/**
 * Chromium 程序化滚动进度曲线（时间比例 → 路程比例）。
 * 源码 cc/base/features.cc：PROGRAMMATIC_SCROLL_ANIMATION_CURVE(0.4, 0.0, 0.0, 1.0, 1500)
 * 即 cubic-bezier(0.4, 0, 0, 1) 的采样表——前 27.5% 时间走完一半路程，长尾爬行收尾。
 * 切换时刻用它的反函数排布才与滚动同节奏。
 */
const SCROLL_CURVE: [number, number][] = [
  [0, 0],
  [0.098, 0.028],
  [0.162, 0.104],
  [0.203, 0.216],
  [0.237, 0.352],
  [0.275, 0.5],
  [0.331, 0.648],
  [0.419, 0.784],
  [0.55, 0.896],
  [0.74, 0.972],
  [0.86, 0.993],
  [1, 1],
];

/** 路程比例 f → 时间比例（对实测曲线做分段线性反插值） */
function scrollCurveTime(f: number): number {
  for (let i = 1; i < SCROLL_CURVE.length; i++) {
    const [t1, p1] = SCROLL_CURVE[i - 1];
    const [t2, p2] = SCROLL_CURVE[i];
    if (f <= p2) {
      const r = p2 === p1 ? 0 : (f - p1) / (p2 - p1);
      return t1 + r * (t2 - t1);
    }
  }
  return 1;
}

/**
 * 时长模型：源码结构为 min(√距离, 上限) ÷ 60 秒（scroll_offset_animation_curve.cc kDeltaBased 分支）；
 * 常数按本机实测校准（308/1048/1900px → 351/660/656ms）：除数取 50、上限 650ms，三点误差 ≤13ms。
 */
function smoothScrollDuration(distance: number): number {
  return Math.min(650, 50 * Math.sqrt(distance));
}

type PanelItem = {
  name: string;
  href: string;
  icon: (p: { className?: string; "data-hovered"?: boolean }) => ReactNode;
  badge?: string;
  /** 右侧灰色计数（文件夹里的文档组数） */
  count?: number;
  exact?: boolean;
  /** 覆盖默认的路径匹配高亮（同前缀快捷入口 / Beta 项不参与选中态） */
  activeOverride?: boolean;
  /** 页内锚点；启用后高亮由滚动位置广播决定 */
  anchor?: string;
  /** 按 ?open= 参数匹配高亮（材料库文件夹） */
  matchOpen?: string;
  /** 同页查询参数导航时不重置滚动位置（点击后还会 scrollIntoView 到目标卡片，如导师抽屉的学校项） */
  preserveScroll?: boolean;
};

type PanelArea = {
  title: ReactNode;
  direction: "left" | "right";
  groups: { name?: string; items: PanelItem[] }[];
};

function switcherTitle(): ReactNode {
  return (
    <div className="mb-3">
      <button className="flex w-full items-center justify-between rounded-lg px-2 py-1.5 text-left text-sm outline-none transition-all duration-75 hover:bg-neutral-200/50 active:bg-neutral-200/80 focus-visible:ring-2 focus-visible:ring-black/50">
        <div className="flex min-w-0 items-center gap-x-2.5 pr-2">
          <div className="min-w-0 truncate text-lg font-semibold leading-7 text-content-emphasis">
            保研 Studio
          </div>
        </div>
        <IconChevronsUpDown className="size-4 shrink-0 text-neutral-400" />
      </button>
    </div>
  );
}

function plainTitle(text: string): ReactNode {
  return (
    <div className="group mb-2 flex items-center gap-3 px-3 py-2">
      <span className="text-content-emphasis text-lg font-semibold">{text}</span>
    </div>
  );
}

function areaConfig(
  area: AreaKey,
  counts: Record<string, number>,
  pathname: string,
  lastRoute: string | null,
): PanelArea {
  switch (area) {
    case "profile":
      return {
        title: plainTitle("我的档案"),
        direction: "left",
        groups: [
          {
            items: [
              { name: "基本信息", href: "/profile#basic", icon: IconUser, anchor: "basic" },
              { name: "教育背景", href: "/profile#education", icon: anim(GraduationCap, capBob), anchor: "education" },
              { name: "学习和工作经历", href: "/profile#studyWork", icon: IconResume, anchor: "studyWork" },
              { name: "档案与户籍", href: "/profile#archive", icon: anim(Archive, archiveLift), anchor: "archive" },
              { name: "家庭主要成员", href: "/profile#family", icon: anim(Users, usersWave), anchor: "family" },
              { name: "学习成绩", href: "/profile#scores", icon: anim(Gauge, gaugeSwing), anchor: "scores" },
              { name: "荣誉速览", href: "/profile#honors", icon: IconTrophy, anchor: "honors" },
            ],
          },
        ],
      };
    case "materials":
      return {
        title: plainTitle("材料库"),
        direction: "left",
        groups: [
          {
            items: FOLDERS.map((f) => ({
              name: f.name,
              href: `/materials?open=${f.key}`,
              icon: IconFolderFile,
              matchOpen: f.key,
              count: counts[f.key] ?? 0,
            })),
          },
          {
            name: "事实源",
            items: [
              {
                name: "经历库",
                href: "/experience",
                icon: ROUTE_ICONS["/experience"],
                count: counts.experience ?? 0,
              },
              { name: "奖励库", href: "/awards", icon: ROUTE_ICONS["/awards"], count: counts.award ?? 0 },
            ],
          },
        ],
      };
    case "targets": {
      // 院校详情页（/targets/36）的 URL 里没有批次信息，用上一次停留的列表页还原高亮；
      // 直接打开详情页（没有历史）时仍然算在总览
      const onDetail = /^\/targets\/\d+$/.test(pathname);
      const restore = onDetail ? (lastRoute ?? "/targets") : null;
      const isOn = (href: string) => pathname === href || restore === href;
      return {
        title: plainTitle("目标院校"),
        direction: "left",
        groups: [
          {
            items: [
              {
                name: "院校总览",
                href: "/targets",
                icon: IconStore,
                count: counts.targets ?? 0,
                activeOverride: isOn("/targets"),
              },
              {
                name: "夏令营",
                href: "/targets/camp",
                icon: CHANNEL_ANIMATED["夏令营"],
                count: counts.camp ?? 0,
                activeOverride: isOn("/targets/camp"),
              },
              {
                name: "预推免",
                href: "/targets/pre",
                icon: CHANNEL_ANIMATED["预推免"],
                count: counts.pre ?? 0,
                activeOverride: isOn("/targets/pre"),
              },
              {
                name: "九推",
                href: "/targets/jiu",
                icon: CHANNEL_ANIMATED["九推"],
                count: counts.jiu ?? 0,
                activeOverride: isOn("/targets/jiu"),
              },
              {
                name: "其它",
                href: "/targets/other",
                icon: CHANNEL_ANIMATED["其它"],
                count: counts.other ?? 0,
                activeOverride: isOn("/targets/other"),
              },
            ],
          },
        ],
      };
    }
    case "advisors": {
      // 抽屉里按学校列一级入口，与页面的三级结构同源（counts 里以 advisor: 前缀存放）；
      // counts 的键序 = 根布局按 updatedAt desc 遍历的首次出现序 = 主界面学校顺序，直接沿用不再排序
      const schools = Object.keys(counts)
        .filter((k) => k.startsWith("advisor:"))
        .map((k) => ({ name: k.slice("advisor:".length), n: counts[k] }));
      return {
        title: plainTitle("导师"),
        direction: "left",
        groups: [
          {
            items: [
              {
                name: "全部导师",
                href: "/advisors",
                icon: ROUTE_ICONS["/advisors"],
                count: counts.advisors ?? 0,
              },
            ],
          },
          ...(schools.length
            ? [
                {
                  name: "按学校",
                  items: schools.map((s) => ({
                    name: s.name,
                    href: `/advisors?s=${encodeURIComponent(s.name)}`,
                    icon: SchoolIcon,
                    count: s.n,
                    // 同属 /advisors 前缀，学校项不参与路径高亮
                    activeOverride: false,
                    // 同页点学校：不重置滚动，展开后由 onPick 平滑滚到该学校卡片
                    preserveScroll: true,
                  })),
                },
              ]
            : []),
        ],
      };
    }
    case "chat":
      return {
        title: plainTitle("AI 对话"),
        direction: "left",
        groups: [
          {
            items: [{ name: "文书生成", href: "/statement", icon: IconMsgs }],
          },
          {
            name: "产出",
            items: [
              { name: "套磁信", href: "/statement", icon: anim(Mail, mailFly), badge: "Beta", activeOverride: false },
              { name: "推荐信", href: "/statement", icon: anim(FileText, fileLines), badge: "Beta", activeOverride: false },
              { name: "面试演练", href: "/statement", icon: anim(MessagesSquare, bubblePop), badge: "Beta", activeOverride: false },
            ],
          },
        ],
      };
    case "learn":
      return {
        title: plainTitle("课程学习"),
        direction: "left",
        groups: [
          {
            items: [
              { name: "课件转考点", href: "/learn", icon: IconFolderFile, badge: "Beta", activeOverride: false },
              { name: "追问清单", href: "/learn", icon: IconMsgs, badge: "Beta", activeOverride: false },
            ],
          },
        ],
      };
    case "ai": {
      const isOn = (href: string) => pathname === href;
      return {
        title: plainTitle("AI 中心"),
        direction: "left",
        groups: [
          {
            items: [
              { name: "模型管理", href: "/ai/model", icon: anim(Settings, gearTurn), activeOverride: isOn("/ai/model") },
              { name: "模型指派", href: "/ai/assign", icon: anim(Waypoints, waypointsPulse), activeOverride: isOn("/ai/assign") },
              { name: "提示词", href: "/ai/prompts", icon: anim(ScrollText, scrollDraw), activeOverride: isOn("/ai/prompts") },
              { name: "统计信息", href: "/ai/stats", icon: anim(ChartColumn, barsRise), activeOverride: isOn("/ai/stats") },
              { name: "消耗明细", href: "/ai/usage", icon: anim(Coins, coinsBounce), activeOverride: isOn("/ai/usage") },
            ],
          },
        ],
      };
    }
  }
}

/** 单独包裹 useSearchParams，避免路由切换时让整个面板 Suspense 重挂载、丢失过渡动画 */
function OpenParamWatcher({ onOpen }: { onOpen: (v: string) => void }) {
  const value = useSearchParams().get("open") ?? "";
  useEffect(() => onOpen(value), [value, onOpen]);
  return null;
}

const AREAS: AreaKey[] = [
  "profile",
  "materials",
  "targets",
  "advisors",
  "chat",
  "learn",
  "ai",
];

/** 可点击的统计行：徽标计数 + 右箭头，让「能点」在 UI 上可见 */
function FooterAction({
  label,
  count,
  tone,
  disabled,
  onClick,
}: {
  label: string;
  count: number;
  /** 徽标配色：red = 待处理动作（触发动机），blue = 需要人工确认 */
  tone: "red" | "blue";
  disabled: boolean;
  onClick: () => void;
}) {
  const active = !disabled && count > 0;
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group flex h-9 w-full items-center gap-2 rounded-lg px-2 text-[13px] transition-colors",
        active
          ? "cursor-pointer text-neutral-700 hover:bg-neutral-100"
          : "cursor-default text-neutral-400",
      )}
    >
      <span className={cn("font-medium", active && "group-hover:text-content-emphasis")}>
        {label}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-1">
        {count > 0 ? (
          <span
            className={cn(
              "flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
              tone === "red" ? "bg-red-600 text-white" : "bg-blue-600 text-white",
            )}
          >
            {count}
          </span>
        ) : (
          <span className="text-[12px] tabular-nums">0</span>
        )}
        <ChevronRight
          size={14}
          className={cn(
            "transition-transform duration-150",
            active
              ? "text-neutral-300 group-hover:translate-x-0.5 group-hover:text-neutral-500"
              : "text-neutral-200",
          )}
        />
      </span>
    </button>
  );
}

/** 秒 → 「45 秒」/「2 分 30 秒」 */
function fmtDur(sec: number): string {
  if (sec < 60) return `${sec} 秒`;
  const m = Math.floor(sec / 60);
  const s = Math.round(sec % 60);
  return s > 0 ? `${m} 分 ${s} 秒` : `${m} 分`;
}

/**
 * 导师抽屉底部固定块：AI 助手（来信分析入口）+ 绑定收件邮箱。
 * 统计与操作都通过 window 事件与 /advisors 页面主体联动（advisors:ai-* 事件）。
 */
function AdvisorDrawerFooter({
  unanalyzed,
  pending,
}: {
  unanalyzed: number;
  pending: number;
}) {
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number; etaSec: number | null } | null>(null);
  const [bindOpen, setBindOpen] = useState(false);
  /** 分析前确认弹窗：会真实调用模型并生成待确认草稿，先确认再执行；耗时按历史平均动态预估 */
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** 弹窗里的耗时预估文案；无历史数据时为 null，回退固定说法 */
  const [etaText, setEtaText] = useState<string | null>(null);

  // 弹窗打开时拉预估依据：历史平均单导师耗时 × 待分析导师数 ÷ 4 路并发
  useEffect(() => {
    if (!confirmOpen) return;
    let alive = true;
    fetch("/api/ai/analyze-advisors")
      .then((r) => r.json())
      .then((j: { avgMs?: number | null; pendingAdvisors?: number }) => {
        if (!alive) return;
        if (j.avgMs && j.pendingAdvisors) {
          const sec = Math.ceil((j.avgMs * j.pendingAdvisors) / 4 / 1000);
          setEtaText(`预计约 ${fmtDur(sec)}（${j.pendingAdvisors} 位导师，按历史平均耗时估算）`);
        } else {
          setEtaText(null);
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [confirmOpen]);

  const analyze = async () => {
    if (busy || unanalyzed === 0) return;
    setBusy(true);
    setProgress({ done: 0, total: unanalyzed, etaSec: null });
    // 开发预览：URL 带 ?mockProgress 时走假进度演示 UI，不调用模型
    if (new URLSearchParams(window.location.search).has("mockProgress")) {
      const t0 = Date.now();
      for (let done = 1; done <= unanalyzed; done++) {
        await new Promise((r) => setTimeout(r, 900));
        const elapsed = (Date.now() - t0) / 1000;
        setProgress({
          done,
          total: unanalyzed,
          etaSec: done < unanalyzed ? Math.ceil((elapsed / done) * (unanalyzed - done)) : null,
        });
      }
      toast.success("（预览模式）分析完成");
      setBusy(false);
      setProgress(null);
      return;
    }
    try {
      const startedAt = Date.now();
      const res = await fetch("/api/ai/analyze-advisors", { method: "POST" });
      // 校验失败（如未指派模型）仍是普通 JSON
      if (!res.ok) {
        const j = await res.json().catch(() => ({}));
        toast.error(j.error ?? "分析失败，请重试");
        return;
      }
      if (!res.body) {
        toast.error("当前环境不支持流式响应");
        return;
      }
      // SSE：每位导师完成推一条进度，结束推汇总
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = "";
      let created = 0;
      let merged = 0;
      let failed = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });
        const parts = buf.split("\n\n");
        buf = parts.pop() ?? "";
        for (const part of parts) {
          if (!part.startsWith("data: ")) continue;
          const evt = JSON.parse(part.slice(6));
          if (evt.type === "progress") {
            // 动态剩余时间：用已观测吞吐（并发已隐含在内）× 剩余导师数
            const elapsed = (Date.now() - startedAt) / 1000;
            const etaSec =
              evt.done < evt.total ? Math.ceil((elapsed / evt.done) * (evt.total - evt.done)) : null;
            setProgress({ done: evt.done, total: evt.total, etaSec });
          } else if (evt.type === "end") {
            created = evt.created;
            merged = evt.merged;
            failed = evt.failed;
          }
        }
      }
      const n = created + merged;
      if (failed > 0) {
        toast.error(`分析完成，但 ${failed} 位导师失败，可重试`);
      } else if (n > 0) {
        toast.success(`已生成 ${created} 条草稿${merged ? `、合并更新 ${merged} 条` : ""}`);
      } else {
        toast.success("没有提取到需要更新的内容");
      }
      // 主页面刷新列表并弹出草稿确认面板
      window.dispatchEvent(new CustomEvent("advisors:ai-analyzed", { detail: { created: n } }));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  return (
    <div className="shrink-0 px-3 pb-3">
      <div className="rounded-xl bg-white p-2.5 shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        {/* 标题行 */}
        <div className="mb-1 flex items-center gap-2 px-1 pt-0.5">
          <IconSpark className="size-[18px] text-neutral-800" />
          <span className="text-[15px] font-semibold text-content-emphasis">AI 助手</span>
        </div>

        {/* 可点击统计行：未分析来信 → 主界面切到只看未分析（不弹框）；待确认草稿 → 打开草稿面板 */}
        <FooterAction
          label="未分析来信"
          count={unanalyzed}
          tone="red"
          disabled={unanalyzed === 0 || busy}
          onClick={() => window.dispatchEvent(new CustomEvent("advisors:unanalyzed"))}
        />
        <FooterAction
          label="待确认草稿"
          count={pending}
          tone="blue"
          disabled={pending === 0}
          onClick={() => window.dispatchEvent(new CustomEvent("advisors:ai-drafts"))}
        />

        {/* 分析 CTA：dub 同款黑色通栏；分析中显示进度条与已处理数 */}
        <button
          onClick={() => setConfirmOpen(true)}
          disabled={unanalyzed === 0 || busy}
          className="relative mt-1.5 flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 overflow-hidden rounded-lg bg-neutral-900 text-[13px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400"
        >
          {progress ? (
            <span
              className="absolute inset-y-0 left-0 bg-neutral-600 transition-all duration-300"
              style={{ width: `${Math.round((progress.done / Math.max(progress.total, 1)) * 100)}%` }}
            />
          ) : null}
          <span className="relative flex items-center gap-1.5">
            {busy ? <Loader2 size={13} className="animate-spin" /> : null}
            {progress
              ? `分析中 ${progress.done}/${progress.total}${
                  progress.etaSec && progress.etaSec > 2 ? ` · 约剩 ${fmtDur(progress.etaSec)}` : ""
                }`
              : unanalyzed > 0
                ? `分析 ${unanalyzed} 封来信`
                : "暂无待分析来信"}
          </span>
        </button>
      </div>

      {/* 绑定收件邮箱入口 */}
      <button
        onClick={() => setBindOpen(true)}
        title="绑定收件邮箱，自动同步套磁往来"
        className="mt-2 flex h-10 w-full cursor-pointer items-center gap-2 rounded-xl border border-neutral-200 bg-white px-3 text-[13px] font-medium text-neutral-700 shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-colors hover:border-neutral-300 hover:bg-neutral-50"
      >
        <MailPlus size={15} className="text-neutral-500" />
        绑定收件邮箱
        <ChevronRight size={14} className="ml-auto text-neutral-300" />
      </button>

      <MailBind open={bindOpen} onClose={() => setBindOpen(false)} />

      {/* 分析确认弹窗：portal 到 body（侧栏容器 transform 会劫持 fixed 定位） */}
      {confirmOpen ? createPortal(
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-black/25" style={{ animation: "fade-in 160ms ease-out" }} onClick={() => setConfirmOpen(false)} />
          <div
            className="relative w-full max-w-[360px] rounded-xl bg-white p-5 shadow-[0_24px_64px_-24px_rgba(16,24,40,0.4)]"
            style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
          >
            <div className="text-[14px] font-semibold text-content-emphasis">分析 {unanalyzed} 封未分析来信？</div>
            <p className="mt-1.5 text-[12.5px] leading-5 text-neutral-600">
              AI 将按导师提取职称、研究方向、招生情况与意向建议，生成待确认草稿；确认保存后才会写入导师库。
            </p>
            <p className="mt-1 text-[12.5px] leading-5 text-neutral-500">{etaText ?? "预计约 1–2 分钟。"}</p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmOpen(false)}
                className="h-8 rounded-md border border-border-subtle px-3 text-[12px] text-neutral-600 transition-colors hover:border-neutral-300"
              >
                取消
              </button>
              <button
                onClick={() => {
                  setConfirmOpen(false);
                  void analyze();
                }}
                disabled={busy}
                className="flex h-8 items-center gap-1.5 rounded-md bg-neutral-900 px-3.5 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
              >
                {busy ? <Loader2 size={12} className="animate-spin" /> : null}
                开始分析
              </button>
            </div>
          </div>
        </div>,
        document.body,
      ) : null}
    </div>
  );
}

export function NavPanel({
  currentArea,
  counts,
}: {
  currentArea: AreaKey | null;
  /** 每个文件夹的文档组数 */
  counts: Record<string, number>;
}) {
  const pathname = usePathname();
  const lastTargetsRoute = useLastTargetsRoute(pathname);
  const [anchor, setAnchor] = useState("");
  const [open, setOpen] = useState("");
  // 点击锚点：点击瞬间预先排定全部档位定时器，时长 = 同量级距离的实测标定值；
  // 切换时刻按滚动缓动曲线的反函数排布（滚动不是匀速的，线性铺开会错位）；
  // 标定复用 spy 已收到的滚动事件（无额外监听/轮询），点过一次同距离后预测即准
  const walkRef = useRef<{
    timers: ReturnType<typeof setTimeout>[];
    until: number;
    /** 本次点击起点（performance.now） */
    start: number;
    /** 最后一次真实滚动事件时刻（标定用） */
    lastScroll: number;
    samples: { d: number; t: number }[];
  }>({ timers: [], until: 0, start: 0, lastScroll: 0, samples: [] });
  // handler 里要读当前高亮（不重挂监听），用 ref 镜像 anchor
  const anchorRef = useRef("");
  useEffect(() => {
    anchorRef.current = anchor;
  }, [anchor]);
  // 位置记忆：所在分区落盘（离开档案区清空 state 时因非空判断不写盘）
  useEffect(() => {
    if (anchor) localStorage.setItem("profile-anchor", anchor);
  }, [anchor]);

  useEffect(() => {
    if (currentArea !== "profile") {
      setAnchor("");
      walkRef.current.timers.forEach(clearTimeout);
      walkRef.current = { timers: [], until: 0, start: 0, lastScroll: 0, samples: [] };
      return;
    }
    // 带 hash 直达（刷新 / 跨页跳转）时从 URL 恢复高亮；否则恢复上次所在分区（位置记忆）
    const h = window.location.hash.slice(1);
    if (h) setAnchor(h);
    else {
      const last = localStorage.getItem("profile-anchor");
      if (last) setAnchor(last);
    }
    const handler = (e: Event) => {
      const { id, source } = (e as CustomEvent<{ id: string; source: "click" | "spy" }>).detail;
      if (source === "click") {
        // 新点击取消上一次未走完的行走
        walkRef.current.timers.forEach(clearTimeout);
        walkRef.current.timers = [];

        const ids = Array.from(document.querySelectorAll('a[href^="/profile#"]'))
          .map((a) => a.getAttribute("href")?.split("#")[1] ?? "")
          .filter(Boolean);
        const from = ids.indexOf(anchorRef.current);
        const to = ids.indexOf(id);
        if (to < 0) return;
        if (from < 0 || from === to) {
          setAnchor(id);
          return;
        }

        // 预先计算本次滚动时长：优先用同量级距离的实测标定，否则用拟合公式
        let distance = 0;
        const container = document.querySelector("[data-scroll-root]");
        const el = document.getElementById(id);
        if (container && el) {
          const margin = parseFloat(getComputedStyle(el).scrollMarginTop || "0") || 0;
          const targetTop = el.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - margin;
          distance = Math.abs(targetTop - container.scrollTop);
        }
        const near = [...walkRef.current.samples].sort((a, b) => Math.abs(a.d - distance) - Math.abs(b.d - distance))[0];
        const duration =
          near && Math.abs(near.d - distance) <= Math.max(220, distance * 0.3)
            ? near.t
            : smoothScrollDuration(distance);

        // 切换时刻按实测滚动曲线的反函数排布（滚动非匀速：慢起步、中段爆发、长尾收尾）
        const step = to > from ? 1 : -1;
        const n = Math.abs(to - from);
        const start = performance.now();
        walkRef.current.until = start + duration + 250;
        walkRef.current.start = start;
        walkRef.current.lastScroll = start;
        for (let k = 1; k <= n; k++) {
          // 末档按视觉到位（97%）提前切换：长尾爬完最后 3% 路程要占 1/4 时长，肉眼早已停住
          const f = k === n ? 0.97 : k / n;
          const tK = duration * scrollCurveTime(f);
          walkRef.current.timers.push(setTimeout(() => setAnchor(ids[from + step * k]), tK));
        }

        // 后台标定：复用 spy 收到的滚动事件回收真实时长，供下一次同量级点击预测
        walkRef.current.timers.push(
          setTimeout(() => {
            const t = Math.round(walkRef.current.lastScroll - start);
            if (t > 150) {
              walkRef.current.samples.push({ d: Math.round(distance), t });
              if (walkRef.current.samples.length > 12) walkRef.current.samples.shift();
            }
          }, duration + 220),
        );
      } else {
        // 行走期间也顺手记录最后一次真实滚动时刻（标定数据源，无额外监听）
        walkRef.current.lastScroll = performance.now();
        if (performance.now() >= walkRef.current.until) setAnchor(id);
      }
    };
    window.addEventListener("profile:section", handler);
    return () => window.removeEventListener("profile:section", handler);
  }, [currentArea]);

  return (
    <div className="flex h-full w-[calc(var(--sidebar-areas-width)-0.5rem)] flex-col rounded-xl bg-neutral-100">
      <Suspense fallback={null}>
        <OpenParamWatcher onOpen={setOpen} />
      </Suspense>
      {/* 可滚动内容 + 底部渐隐 */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        <div className="scrollbar-hide max-h-full overflow-y-auto overflow-x-hidden rounded-xl">
          <div className="relative flex flex-col p-3 text-neutral-500">
            <div className="relative w-full overflow-hidden">
              {AREAS.map((area) => {
                const config = areaConfig(area, counts, pathname, lastTargetsRoute);
                return (
                  <Area
                    key={area}
                    visible={area === currentArea}
                    direction={config.direction}
                  >
                    {config.title}
                    <div className="flex flex-col gap-8">
                      {config.groups.map((group, idx) => (
                        <div key={idx} className="flex flex-col gap-0.5">
                          {group.name ? (
                            <div className="mb-2 pl-3 text-sm text-neutral-500">
                              {group.name}
                            </div>
                          ) : null}
                          {group.items.map((item) => (
                            <NavItem
                              key={item.name}
                              item={item}
                              pathname={pathname}
                              anchor={anchor}
                              openKey={open}
                            />
                          ))}
                        </div>
                      ))}
                    </div>
                  </Area>
                );
              })}
            </div>
          </div>
        </div>
        <div className="pointer-events-none absolute bottom-0 left-0 z-10 h-16 w-full rounded-b-lg bg-gradient-to-t from-neutral-100 to-transparent"></div>
      </div>
      {currentArea === "advisors" ? (
        <AdvisorDrawerFooter
          unanalyzed={counts.aiUnanalyzed ?? 0}
          pending={counts.aiDrafts ?? 0}
        />
      ) : null}
    </div>
  );
}

function NavItem({
  item,
  pathname,
  anchor,
  openKey,
}: {
  item: PanelItem;
  pathname: string;
  anchor: string;
  openKey: string;
}) {
  const Icon = item.icon;
  const router = useRouter();
  const [hovered, setHovered] = useState(false);
  // matchOpen 显式给出时（含空串）按 ?open= 判断高亮，空串表示「没有 open 参数的默认视图」
  const isActive =
    item.matchOpen !== undefined
      ? openKey === item.matchOpen
      : item.anchor
        ? anchor === item.anchor
        : (item.activeOverride ??
          (item.exact
            ? pathname === item.href
            : pathname.startsWith(item.href.split(/[?#]/)[0])));

  return (
    <Link
      href={item.href}
      data-active={isActive}
      onPointerEnter={() => {
        setHovered(true);
        // 悬停即预取，把 RSC 往返提前到 hover 阶段
        router.prefetch(item.href);
      }}
      onPointerLeave={() => setHovered(false)}
      onClick={(e) => {
        // 已在目标页时，锚点改为平滑滚动（主内容在嵌套滚动容器内）
        const hash = item.href.split("#")[1];
        if (hash && pathname.startsWith(item.href.split("#")[0])) {
          e.preventDefault();
          // source=click：蓝标由「实测滚动进度」驱动逐档行走（不估算时长），停稳钉在目标
          window.dispatchEvent(new CustomEvent("profile:section", { detail: { id: hash, source: "click" } }));
          document.getElementById(hash)?.scrollIntoView({
            behavior: "smooth",
            block: "start",
          });
          return;
        }
        // 同页查询参数导航：Next 默认会把滚动重置到顶部，导致后续 scrollIntoView 从顶部滚起；
        // 改用 scroll:false 导航，保留当前位置（导师抽屉点学校 → 平滑滚到该学校卡片）
        if (item.preserveScroll && pathname === item.href.split(/[?#]/)[0]) {
          e.preventDefault();
          router.push(item.href, { scroll: false });
        }
      }}
      className={cn(
        "text-content-default group flex h-8 items-center justify-between rounded-lg p-2 text-sm leading-none transition-[background-color,color,font-weight] duration-75",
        "outline-none focus-visible:ring-2 focus-visible:ring-black/50",
        isActive
          ? "bg-blue-100/50 font-medium text-blue-600 hover:bg-blue-100/80 active:bg-blue-100"
          : "hover:bg-bg-inverted/5 active:bg-bg-inverted/10",
      )}
    >
      <span className="flex min-w-0 flex-1 items-center gap-2.5">
        <Icon
          className="size-4 shrink-0 group-data-[active=true]:text-blue-600"
          data-hovered={hovered}
        />
        <span className="truncate">{item.name}</span>
      </span>
      {item.count !== undefined || item.badge ? (
        <span className="ml-2 flex shrink-0 items-center gap-2">
          {item.count !== undefined ? (
            <span
              className={cn(
                "text-[11px] tabular-nums",
                isActive ? "text-blue-500/70" : "text-neutral-400",
              )}
            >
              {item.count}
            </span>
          ) : null}
          {item.badge ? (
            <span
              className={cn(
                "flex items-center justify-center rounded px-1.5 py-0.5 text-xs font-semibold",
                isActive ? "bg-blue-600 text-white" : "bg-blue-100 text-blue-600",
              )}
            >
              {item.badge}
            </span>
          ) : null}
        </span>
      ) : null}
    </Link>
  );
}

function Area({
  visible,
  direction,
  children,
}: {
  visible: boolean;
  direction: "left" | "right";
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        // Tailwind v4 的 translate-x 工具类作用在独立 CSS translate 属性上（不是 transform），
        // 过渡列表必须显式包含 translate，否则切换分区时位移瞬跳、只剩淡入淡出
        "left-0 top-0 flex flex-col md:transition-[opacity,translate] md:duration-300",
        visible
          ? "relative w-full opacity-100"
          : cn(
              "pointer-events-none absolute inset-0 overflow-hidden opacity-0",
              direction === "left" ? "-translate-x-full" : "translate-x-full",
            ),
      )}
      aria-hidden={!visible ? "true" : undefined}
      inert={!visible}
    >
      {children}
    </div>
  );
}
