import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { ListChecks, Mail, MoreHorizontal, Sun } from "lucide-react";
import {
  dotsBounce,
  IconAdvisor,
  IconBookFlip,
  IconFolderFile,
  IconJiu,
  IconPre,
  IconSpark,
  IconStore,
  IconTrophy,
  IconUser,
  listCheckDraw,
  mailLift,
  PulseIcon,
  sunSpin,
} from "@/components/icons";

/** 可接收悬停态的图标组件（PulseIcon / 自定义动画图标均符合） */
export type IconComponent = ((p: {
  className?: string;
  "data-hovered"?: boolean;
}) => ReactNode) & { displayName?: string };

/** lucide 图标 → PulseIcon 组件（缓存组件身份：每次渲染新建组件会 remount 导致动画重播） */
const animCache = new Map<string, IconComponent>();
export function anim(I: LucideIcon, custom?: (svg: SVGSVGElement) => Animation[]): IconComponent {
  const key = `${I.displayName ?? I.name}:${custom?.name ?? ""}`;
  let C = animCache.get(key);
  if (!C) {
    // 组件按 key 缓存、身份稳定；displayName 在赋值后设置，规则看不到这一步
    // eslint-disable-next-line react/display-name
    C = (p) => <PulseIcon icon={I} animate={custom} {...p} />;
    C.displayName = `Anim(${key})`;
    animCache.set(key, C);
  }
  return C;
}

/** 经历库 / 奖励库的标题图标（按路由段取） */
export const ROUTE_ICONS: Record<string, IconComponent> = {
  "/profile": IconUser,
  "/materials": IconFolderFile,
  "/targets": IconStore,
  "/advisors": IconAdvisor,
  "/statement": anim(Mail, mailLift),
  "/learn": IconBookFlip,
  "/experience": anim(ListChecks, listCheckDraw),
  "/awards": IconTrophy,
  "/ai": IconSpark,
};

/** 四个批次的标题图标（按批次名取），侧栏抽屉与顶栏共用同一动效 */
export const CHANNEL_ANIMATED: Record<string, IconComponent> = {
  夏令营: anim(Sun, sunSpin),
  预推免: IconPre,
  九推: IconJiu,
  其它: anim(MoreHorizontal, dotsBounce),
};
