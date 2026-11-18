"use client";

import {
  Archive,
  ChartColumn,
  Coins,
  FileText,
  Gauge,
  GraduationCap,
  Landmark,
  Mail,
  MessagesSquare,
  Package,
  PenLine,
  RefreshCw,
  ScrollText,
  Settings,
  Users,
  Waypoints,
  Wrench,
} from "lucide-react";
import type { ReactNode } from "react";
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
  mailLift,
  packageDraw,
  penWrite,
  scrollDraw,
  usersWave,
  waypointsPulse,
  wrenchSwing,
} from "@/components/icons";
import {
  IconBookFlip,
  IconMsgs,
  IconStore,
  IconTrophy,
  IconUser,
} from "@/components/icons";
import { anim, CHANNEL_ANIMATED, ROUTE_ICONS } from "@/components/route-icons";
import type { AreaKey } from "@/components/app-sidebar";
import { FOLDERS } from "@/lib/folders";
import { courseStats, demoCourses } from "@/app/learn/demo-data";

const SchoolIcon = anim(Landmark);

export type PanelItem = {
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
  /** 按 ?scene= 参数匹配高亮（AI 文书场景） */
  scene?: string;
  /** 按 ?tab= 参数匹配高亮（课程工作台的功能页签） */
  tab?: string;
  /** 同页查询参数导航时不重置滚动位置（点击后还会 scrollIntoView 到目标卡片，如导师抽屉的学校项） */
  preserveScroll?: boolean;
};

export type PanelArea = {
  title: ReactNode;
  direction: "left" | "right";
  groups: { name?: string; items: PanelItem[] }[];
};

function plainTitle(text: string): ReactNode {
  return (
    <div className="group mb-2 flex items-center gap-3 px-3 py-2">
      <span className="text-content-emphasis text-lg font-semibold">{text}</span>
    </div>
  );
}

export function areaConfig(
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
    case "statement":
      // 场景即 AI 文书的子导航，与档案/导师等板块的栏2子项同模式
      return {
        title: plainTitle("AI 文书"),
        direction: "left",
        groups: [
          {
            items: [
              { name: "套磁信", href: "/statement?scene=taocixin", scene: "taocixin", icon: anim(Mail, mailLift) },
              { name: "回复邮件", href: "/statement?scene=reply", scene: "reply", icon: IconMsgs },
              { name: "个人陈述", href: "/statement?scene=ps", scene: "ps", icon: anim(FileText, fileLines) },
              { name: "面试介绍", href: "/statement?scene=interview", scene: "interview", icon: anim(MessagesSquare, bubblePop) },
              { name: "推荐信", href: "/statement?scene=recommend", scene: "recommend", icon: anim(PenLine, penWrite) },
            ],
          },
        ],
      };
    case "learn": {
      // 栏 2 = 场景导航（AI 文书同模式）：课程主页 + 当前课程的五个场景；?scene= 与工作台同源。
      // 不在课程页时列最近课程，避免进课程前栏 2 是空的；掌握地图并入工作台主页场景，不再单列
      const courseId = /^\/learn\/(\d+)$/.exec(pathname)?.[1];
      const course = courseId ? demoCourses.find((c) => c.id === courseId) : undefined;
      const stats = course ? courseStats(course) : null;
      return {
        title: plainTitle("课程学习"),
        direction: "left",
        groups: [
          {
            items: [
              { name: "课程主页", href: "/learn", icon: IconFolderFile, count: demoCourses.length, exact: true },
            ],
          },
          ...(course && stats
            ? [
                {
                  name: course.name,
                  items: [
                    { name: "主页", href: `/learn/${course.id}?scene=home`, scene: "home", icon: anim(Waypoints, waypointsPulse) },
                    { name: "知识卡", href: `/learn/${course.id}?scene=card`, scene: "card", icon: IconBookFlip, count: stats.points },
                    { name: "复习", href: `/learn/${course.id}?scene=review`, scene: "review", icon: RefreshCw, count: course.review.length },
                    { name: "自测", href: `/learn/${course.id}?scene=quiz`, scene: "quiz", icon: IconMsgs, count: course.questions.length },
                    { name: "问答", href: `/learn/${course.id}?scene=qa`, scene: "qa", icon: anim(MessagesSquare, bubblePop), count: course.qa.filter((m) => m.role === "user").length },
                  ],
                },
              ]
            : [
                {
                  name: "最近课程",
                  items: demoCourses.map((c) => ({
                    name: c.name,
                    href: `/learn/${c.id}`,
                    icon: IconBookFlip,
                    count: courseStats(c).points,
                    activeOverride: false,
                  })),
                },
              ]),
        ],
      };
    }
    case "ai": {
      const isOn = (href: string) => pathname === href;
      return {
        title: plainTitle("AI 中心"),
        direction: "left",
        groups: [
          {
            name: "模型",
            items: [
              { name: "模型管理", href: "/ai/model", icon: anim(Settings, gearTurn), activeOverride: isOn("/ai/model") },
              { name: "模型指派", href: "/ai/assign", icon: anim(Waypoints, waypointsPulse), activeOverride: isOn("/ai/assign") },
            ],
          },
          {
            name: "Agent 能力",
            items: [
              { name: "工具箱", href: "/ai/tools", icon: anim(Wrench, wrenchSwing), activeOverride: isOn("/ai/tools") },
              { name: "提示词", href: "/ai/prompts", icon: anim(ScrollText, scrollDraw), activeOverride: isOn("/ai/prompts") },
            ],
          },
          {
            name: "数据与统计",
            items: [
              { name: "统计信息", href: "/ai/stats", icon: anim(ChartColumn, barsRise), activeOverride: isOn("/ai/stats") },
              { name: "消耗明细", href: "/ai/usage", icon: anim(Coins, coinsBounce), activeOverride: isOn("/ai/usage") },
              { name: "存档管理", href: "/ai/archive", icon: anim(Package, packageDraw), activeOverride: isOn("/ai/archive") },
            ],
          },
        ],
      };
    }
  }
}

/** 顶栏标题解析（site-header 用）：按栏 2 条目的选中规则取当前条目，单一事实源——
 *  新增子页只登记在 areaConfig 里，顶栏自动跟随，不再各表手抄。
 *  scene 由调用方从 URL 取；matchOpen（材料库文件夹）与 anchor（档案页）项不参与，两处页头各有自己的标题逻辑 */
export function activeNavItem(
  area: AreaKey,
  pathname: string,
  opts: { scene?: string; tab?: string; lastRoute?: string | null } = {},
): PanelItem | null {
  const config = areaConfig(area, {}, pathname, opts.lastRoute ?? null);
  for (const group of config.groups) {
    for (const item of group.items) {
      const active =
        item.scene !== undefined
          ? (opts.scene ?? "") === item.scene
          : item.tab !== undefined
            ? (opts.tab ?? "card") === item.tab
            : item.matchOpen !== undefined || item.anchor !== undefined
            ? false
            : (item.activeOverride ?? (item.exact ? pathname === item.href : pathname.startsWith(item.href.split(/[?#]/)[0])));
      if (active) return item;
    }
  }
  return null;
}

export const AREAS: AreaKey[] = [
  "profile",
  "materials",
  "targets",
  "advisors",
  "statement",
  "learn",
  "ai",
];
