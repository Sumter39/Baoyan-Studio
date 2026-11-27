"use client";

import { useEffect, useId, useRef } from "react";
import { Folder } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode, SVGProps } from "react";

type P = SVGProps<SVGSVGElement> & { "data-hovered"?: boolean };

/* ============================ 动画基础设施 ============================ */

function cubicBezier(x1: number, y1: number, x2: number, y2: number) {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const sampleX = (t: number) => ((ax * t + bx) * t + cx) * t;
  const sampleY = (t: number) => ((ay * t + by) * t + cy) * t;
  const sampleDX = (t: number) => (3 * ax * t + 2 * bx) * t + cx;
  return (x: number) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    let t = x;
    for (let i = 0; i < 6; i++) {
      const dx = sampleX(t) - x;
      if (Math.abs(dx) < 1e-6) return sampleY(t);
      const d = sampleDX(t);
      if (Math.abs(d) < 1e-6) break;
      t -= dx / d;
    }
    return sampleY(t);
  };
}

const easeInOut = cubicBezier(0.645, 0.045, 0.355, 1);
const easeOut = cubicBezier(0.215, 0.61, 0.355, 1);
const easeOutBack = cubicBezier(0.34, 1.56, 0.64, 1);

/** [from, to] 子窗口内的进度，钳到 [0, 1] */
function segment(t: number, from: number, to: number) {
  return Math.min(Math.max((t - from) / (to - from), 0), 1);
}

function clearStyles(elements: Iterable<SVGElement>, props: string[]) {
  for (const el of elements) {
    for (const prop of props) el.style[prop as never] = "";
  }
}

/**
 * 触发一次播完整段的 rAF 帧动画，与栏 2 的 WAAPI 同款 fire-and-forget：
 * 只在 hovered false→true 的跳变时从头播放，播放期间移开鼠标/触屏抬起都不打断。
 * 触屏 tap 会连发 pointerenter→pointerup→pointerleave，若按 hovered 驱动（false 即取消复位），
 * 动画刚起就被杀——手机上点轨道图标没动效的根源。frame / reset 经 ref 读取，调用方每次渲染重建函数也不会打断正在跑的动画。
 */
function useIconAnimation(
  hovered: boolean | undefined,
  duration: number,
  frame: (svg: SVGSVGElement, t: number) => void,
  reset: (svg: SVGSVGElement) => void,
) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const latest = useRef({ duration, frame, reset });
  const prevHovered = useRef(hovered);

  // 动画回调经 ref 读取最新配置；提交后更新，避免 render 期间写 ref。
  // 与 hovered 触发动效分开，调用方重渲染不会打断正在播放的动画。
  useEffect(() => {
    latest.current = { duration, frame, reset };
  }, [duration, frame, reset]);

  useEffect(() => {
    const was = prevHovered.current;
    prevHovered.current = hovered;
    // 同值渲染重跑不触发；true→false（移开/触屏抬起）不打断
    if (hovered === was || !hovered) return;
    const el = svgRef.current;
    if (!el) return;

    // 新触发收掉上一轮：快速重复触发总是从头播
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);

    latest.current.reset(el);
    latest.current.frame(el, 0);
    const start = performance.now();
    const tick = (now: number) => {
      const t = (now - start) / latest.current.duration;
      if (t >= 1 || !el.isConnected) {
        latest.current.reset(el);
        rafRef.current = null;
        return;
      }
      latest.current.frame(el, t);
      rafRef.current = requestAnimationFrame(tick);
    };
    rafRef.current = requestAnimationFrame(tick);
  }, [hovered]);

  // 只在卸载时收尾（hovered 变化不取消——fire-and-forget）
  useEffect(
    () => () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    },
    [],
  );

  return svgRef;
}

const BOX = { transformBox: "fill-box", transformOrigin: "center" } as const;
const overflowVisible = { overflow: "visible" } as const;

function svg(className: string | undefined, children: ReactNode) {
  return (
    <svg viewBox="0 0 18 18" fill="none" className={className ?? "size-5 text-content-default"}>
      {children}
    </svg>
  );
}

/* ============================ 图标 ============================ */

/** lucide 图标的悬停动画；不传 animate 时退化为整体缩放脉冲 */
export function PulseIcon({
  icon: Icon,
  className,
  "data-hovered": hovered,
  animate,
  ...rest
}: P & {
  icon: LucideIcon;
  animate?: (svg: SVGSVGElement) => Animation[];
}) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    if (hovered && ref.current) {
      if (animate) {
        animate(ref.current);
        return;
      }
      ref.current.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.12)" },
          { transform: "scale(1)" },
        ],
        { duration: 650, easing: "ease-out" },
      );
    }
  }, [hovered, animate]);
  return (
    <Icon
      ref={ref}
      className={className}
      strokeWidth={1.5}
      data-hovered={hovered}
      {...rest}
    />
  );
}

/* 学习成绩：仪表指针绕轴心摆动一回 */
export function gaugeSwing(svg: SVGSVGElement): Animation[] {
  const needle = svg.querySelector<SVGPathElement>("path");
  if (!needle) return [];
  needle.style.transformBox = "fill-box";
  needle.style.transformOrigin = "0% 100%";
  return [
    needle.animate(
      [
        { transform: "rotate(0deg)" },
        { transform: "rotate(-90deg)" },
        { transform: "rotate(0deg)" },
      ],
      { duration: 700, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
    ),
  ];
}

/* 教育背景：帽体上下浮动，流苏随后摆动 */
export function capBob(svg: SVGSVGElement): Animation[] {
  const paths = svg.querySelectorAll("path");
  const cap = paths[0];
  const band = paths[1];
  if (!cap || !band) return [];
  cap.style.transformBox = "fill-box";
  cap.style.transformOrigin = "50% 80%";
  band.style.transformBox = "fill-box";
  band.style.transformOrigin = "50% 0%";
  return [
    // 抛帽：压低蓄势 → 弹起带轻微旋转 → 过冲回落定住
    cap.animate(
      [
        { transform: "translateY(7%) rotate(-7deg)" },
        { transform: "translateY(-26%) rotate(6deg)", offset: 0.42 },
        { transform: "translateY(2%) rotate(-3deg)", offset: 0.74 },
        { transform: "translateY(0%) rotate(0deg)" },
      ],
      { duration: 700, easing: "ease-in-out" },
    ),
    // 帽下沿随落定甩动
    band.animate(
      [
        { transform: "rotate(0deg)" },
        { transform: "rotate(16deg)", offset: 0.5 },
        { transform: "rotate(0deg)" },
      ],
      { duration: 700, easing: "ease-in-out", delay: 240 },
    ),
  ];
}

/* 夏令营：太阳射线缓慢减速转过 90°（八重对称，转完与原状无异），圆心同步轻缩放 */
export function sunSpin(svg: SVGSVGElement): Animation[] {
  const circle = svg.querySelector<SVGCircleElement>("circle");
  const rays = svg.querySelectorAll<SVGPathElement>("path");
  const out: Animation[] = [];
  rays.forEach((ray) => {
    ray.style.transformBox = "view-box";
    ray.style.transformOrigin = "50% 50%";
    out.push(
      ray.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(90deg)" }],
        { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      ),
    );
  });
  if (circle) {
    circle.style.transformBox = "fill-box";
    circle.style.transformOrigin = "50% 50%";
    out.push(
      circle.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }],
        { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      ),
    );
  }
  // 射线绕心转 90° 后与原点重合，单看转动几乎无变化，配一次整体脉冲让它可见
  out.push(
    svg.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.14)", offset: 0.35 },
        { transform: "scale(1)" },
      ],
      { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    ),
  );
  return out;
}

/* 其它：三个点从左到右依次放大回弹（打字指示器） */
export function dotsBounce(svg: SVGSVGElement): Animation[] {
  const dots = svg.querySelectorAll<SVGCircleElement>("circle");
  const out: Animation[] = [];
  dots.forEach((dot, i) => {
    dot.style.transformBox = "fill-box";
    dot.style.transformOrigin = "50% 50%";
    out.push(
      dot.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.45)" }, { transform: "scale(1)" }],
        { duration: 500, delay: i * 100, easing: "ease-in-out" },
      ),
    );
  });
  return out;
}

/* 套磁信（AI 对话/产出）：拾起寄出 —— 信封整体拎起微倾再放回，底部两道速度线一擦即散 */
export function mailLift(svg: SVGSVGElement): Animation[] {
  const rect = svg.querySelector<SVGRectElement>("rect");
  const flap = svg.querySelector<SVGPathElement>("path");
  if (!rect || !flap) return [];
  const D = 680;
  // 刚性运动：两件绕同一绝对点 (12, 13.6) 旋转（fill-box 的 origin 相对各自 bbox 左上角：rect (2,4)、flap (2,7)）
  const frames = [
    { transform: "translate(0, 0) rotate(0deg)" },
    { transform: "translate(0.5px, -1.8px) rotate(-4deg)", offset: 0.29, easing: "ease-out" },
    { transform: "translate(0.5px, -1.8px) rotate(-4deg)", offset: 0.55 },
    { transform: "translate(0.1px, -0.3px) rotate(-0.8deg)", offset: 0.87, easing: "ease-in-out" },
    { transform: "translate(0, 0) rotate(0deg)" },
  ];
  const bodyAnims = [
    { el: rect, origin: "10px 9.6px" },
    { el: flap, origin: "10px 6.6px" },
  ].map(({ el, origin }) => {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = origin;
    return el.animate(frames, { duration: D });
  });

  // 底部速度线：沿线画出再擦掉，播完移除还原图标
  svg.querySelectorAll(".mail-lift-line").forEach((n) => n.remove()); // 快速重悬停时清旧线
  const lineSpecs = [
    { d: "M4.5 22.4h3.5", len: 3.5, hold: 0.55, end: 0.84, fadeIn: 0.12 },
    { d: "M11 22.4h6.5", len: 6.5, hold: 0.615, end: 0.91, fadeIn: 0.15 },
  ];
  const lineAnims = lineSpecs.map((s) => {
    const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
    line.setAttribute("d", s.d);
    line.setAttribute("class", "mail-lift-line");
    line.style.strokeDasharray = `${s.len}`;
    line.style.opacity = "0";
    svg.appendChild(line);
    return line.animate(
      [
        { strokeDashoffset: `${s.len}`, opacity: 0 },
        { opacity: 0.85, offset: s.fadeIn },
        { strokeDashoffset: "0", opacity: 0.85, offset: s.hold },
        { strokeDashoffset: `-${s.len}`, opacity: 0, offset: s.end },
        { strokeDashoffset: `-${s.len}`, opacity: 0 },
      ],
      { duration: D },
    );
  });
  Promise.allSettled(lineAnims.map((a) => a.finished)).then(() => {
    svg.querySelectorAll(".mail-lift-line").forEach((n) => n.remove());
  });
  return [...bodyAnims, ...lineAnims];
}

/* 推荐信（AI 对话/产出）：信纸轻抬 + 三行文案从左依次擦出 */
export function fileLines(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  // path 序：[信纸主体, 折角, 三行文案...]；lines = 文案行
  const lines = paths.slice(2);
  const out: Animation[] = [
    svg.animate(
      [
        { transform: "translateY(0)" },
        { transform: "translateY(-6%)" },
        { transform: "translateY(0)" },
      ],
      { duration: 700, easing: "ease-in-out" },
    ),
  ];
  lines.forEach((el, i) => {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "0% 50%";
    out.push(
      el.animate(
        [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
        { duration: 340, delay: 80 + i * 110, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)", fill: "backwards" },
      ),
    );
  });
  return out;
}

/* 推荐信：笔点两下 —— 笔尖点两下、横线分两段描完，收笔轻抬一下（用户选定的 V3） */
export function penWrite(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  const line = paths[0];
  const pen = paths[1];
  const out: Animation[] = [];
  if (pen) {
    pen.style.transformBox = "fill-box";
    pen.style.transformOrigin = "18% 90%"; // 靠笔尖
    out.push(
      pen.animate(
        [
          { transform: "rotate(0deg)" },
          { transform: "translateY(1.3px) rotate(-6deg)", offset: 0.22, easing: "ease-in-out" },
          { transform: "rotate(0deg)", offset: 0.41, easing: "ease-in-out" },
          { transform: "translateY(1.3px) rotate(-6deg)", offset: 0.6, easing: "ease-in-out" },
          { transform: "translateY(-1.5px) rotate(2deg)", offset: 0.79, easing: "ease-in-out" },
          { transform: "rotate(0deg)", easing: "ease-out" },
        ],
        { duration: 700 },
      ),
    );
  }
  if (line) {
    const len = line.getTotalLength();
    line.style.strokeDasharray = `${len}`;
    const anim = line.animate(
      [
        { strokeDashoffset: len },
        { strokeDashoffset: len, offset: 0.25, easing: "ease-in-out" },
        { strokeDashoffset: len * (4 / 9), offset: 0.38, easing: "ease-in-out" },
        { strokeDashoffset: len * (4 / 9), offset: 0.5, easing: "ease-in-out" },
        { strokeDashoffset: 0, offset: 0.75 },
      ],
      { duration: 700, fill: "backwards" },
    );
    anim.onfinish = () => {
      line.style.strokeDasharray = "";
      line.style.strokeDashoffset = "";
    };
    out.push(anim);
  }
  return out;
}

/* 面试演练（AI 对话/产出）：两只气泡先后轻弹（幅度与其它图标一致） */
export function bubblePop(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  const out: Animation[] = [];
  const pop = (el: SVGPathElement, delay: number) => {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "50% 50%";
    out.push(
      el.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.18)", offset: 0.45 },
          { transform: "scale(1)" },
        ],
        { duration: 480, delay, easing: "ease-in-out" },
      ),
    );
  };
  paths.slice(0, 2).forEach((el, i) => pop(el, i * 140));
  return out;
}

/* 模型指派（AI 中心）：三个节点依次脉冲，连线不动 */
export function waypointsPulse(svg: SVGSVGElement): Animation[] {
  const nodes = svg.querySelectorAll<SVGCircleElement>("circle");
  const out: Animation[] = [];
  nodes.forEach((node, i) => {
    node.style.transformBox = "fill-box";
    node.style.transformOrigin = "50% 50%";
    out.push(
      node.animate(
        [
          { transform: "scale(1)" },
          { transform: "scale(1.45)", offset: 0.45 },
          { transform: "scale(1)" },
        ],
        { duration: 460, delay: i * 110, easing: "ease-in-out" },
      ),
    );
  });
  return out;
}

/* 模型管理：齿轮绕心转过 90°（回弹定住），中轴圆点同步轻缩放 */
export function gearTurn(svg: SVGSVGElement): Animation[] {
  const gear = svg.querySelector<SVGPathElement>("path");
  const axis = svg.querySelector<SVGCircleElement>("circle");
  const out: Animation[] = [];
  if (gear) {
    gear.style.transformBox = "view-box";
    gear.style.transformOrigin = "50% 50%";
    out.push(
      gear.animate(
        [{ transform: "rotate(0deg)" }, { transform: "rotate(90deg)" }],
        { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      ),
    );
  }
  if (axis) {
    axis.style.transformBox = "fill-box";
    axis.style.transformOrigin = "50% 50%";
    out.push(
      axis.animate(
        [{ transform: "scale(1)" }, { transform: "scale(1.3)", offset: 0.4 }, { transform: "scale(1)" }],
        { duration: 720, easing: "ease-in-out" },
      ),
    );
  }
  // 齿轮对称度高，单看转动变化细微，配一次整体脉冲让动效可感知（sunSpin 同款处理）
  out.push(
    svg.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.12)", offset: 0.35 }, { transform: "scale(1)" }],
      { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    ),
  );
  return out;
}

/* 工具箱：扳手绕柄头摆一下再回位，整体轻脉冲（单 path 图标，路径级旋转不吃栅格化） */
export function wrenchSwing(svg: SVGSVGElement): Animation[] {
  const wrench = svg.querySelector<SVGPathElement>("path");
  const out: Animation[] = [];
  if (wrench) {
    wrench.style.transformBox = "view-box";
    wrench.style.transformOrigin = "84% 14%";
    out.push(
      wrench.animate(
        [
          { transform: "rotate(0deg)" },
          { transform: "rotate(-24deg)", offset: 0.45 },
          { transform: "rotate(0deg)" },
        ],
        { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
      ),
    );
  }
  out.push(
    svg.animate(
      [{ transform: "scale(1)" }, { transform: "scale(1.1)", offset: 0.35 }, { transform: "scale(1)" }],
      { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" },
    ),
  );
  return out;
}

/* 提示词：两行文案从左擦出，卷纸轮廓随后描出，整轴轻晃一下 */
export function scrollDraw(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGGeometryElement>("path"));
  // lucide scroll-text：[两行短文案, 顶缘卷线, 卷纸主体]
  const lines = paths.slice(0, 2);
  const sheet = paths.slice(2);
  const out: Animation[] = [
    svg.animate(
      [
        { transform: "rotate(0deg)" },
        { transform: "rotate(-6deg)", offset: 0.4 },
        { transform: "rotate(0deg)" },
      ],
      { duration: 700, easing: "ease-in-out" },
    ),
  ];
  svg.style.transformBox = "fill-box";
  svg.style.transformOrigin = "0% 100%";
  lines.forEach((el, i) => {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "0% 50%";
    out.push(
      el.animate(
        [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
        { duration: 300, delay: 60 + i * 110, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)", fill: "backwards" },
      ),
    );
  });
  sheet.forEach((el, i) => {
    const len = el.getTotalLength();
    el.style.strokeDasharray = `${len}`;
    const anim = el.animate(
      [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
      { duration: 400, delay: 150 + i * 170, easing: "cubic-bezier(0.65, 0, 0.35, 1)", fill: "backwards" },
    );
    anim.onfinish = () => {
      el.style.strokeDasharray = "";
      el.style.strokeDashoffset = "";
    };
    out.push(anim);
  });
  return out;
}

/* 统计信息：三根柱子自底向上错峰长出（左→右，回弹定住），轴线不动 */
export function barsRise(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  if (paths.length < 4) return [];
  // lucide chart-column：[轴线, 右柱, 中柱, 左柱]
  const bars = [paths[3], paths[2], paths[1]];
  const out: Animation[] = [];
  bars.forEach((bar, i) => {
    bar.style.transformBox = "fill-box";
    bar.style.transformOrigin = "50% 100%";
    out.push(
      bar.animate(
        [{ transform: "scaleY(0.08)" }, { transform: "scaleY(1)" }],
        { duration: 480, delay: i * 110, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)", fill: "backwards" },
      ),
    );
  });
  return out;
}

/* 消耗明细：两枚硬币先后弹跳（前枚先起、后枚跟上），像数硬币 */
export function coinsBounce(svg: SVGSVGElement): Animation[] {
  const circle = svg.querySelector<SVGCircleElement>("circle");
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  // lucide coins：前币 = 圆 + 圆内竖线(paths[1])；后币 = 外弧(paths[0]) + 斜线(paths[2])
  const front = [circle, paths[1]].filter(Boolean) as SVGElement[];
  const back = [paths[0], paths[2]].filter(Boolean) as SVGElement[];
  const out: Animation[] = [];
  const hop = (els: SVGElement[], delay: number, lift: string) => {
    els.forEach((el) => {
      el.style.transformBox = "fill-box";
      el.style.transformOrigin = "50% 50%";
      out.push(
        el.animate(
          [{ transform: "translateY(0)" }, { transform: `translateY(${lift})` }, { transform: "translateY(0)" }],
          { duration: 480, delay, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
        ),
      );
    });
  };
  hop(front, 0, "-12%");
  hop(back, 140, "-8%");
  return out;
}

/* 学习和工作经历：经历时间线——主轴自上而下描出，两个节点依次弹定，右侧条目线错峰擦出 */
const RESUME_DURATION = 700;
const resumeFrame = (svg: SVGSVGElement, t: number) => {
  const spine = svg.querySelector<SVGPathElement>("[data-spine]");
  const dots = svg.querySelectorAll<SVGCircleElement>("[data-dot]");
  const bars = svg.querySelectorAll<SVGPathElement>("[data-bar]");

  // 主轴自上而下快速描出，节点从上方砸落弹定，条目错峰擦出
  if (spine) {
    const len = spine.getTotalLength();
    const p = easeOut(segment(t, 0, 0.35));
    spine.style.strokeDasharray = `${len}`;
    spine.style.strokeDashoffset = `${len * (1 - p)}`;
  }

  dots.forEach((dot, i) => {
    const s = easeOutBack(segment(t, 0.16 + i * 0.26, 0.44 + i * 0.26));
    dot.style.transform = `translateY(${(1 - s) * -2}px) scale(${Math.max(s, 0.001)})`;
  });

  bars.forEach((bar, i) => {
    const w = easeOutBack(segment(t, 0.34 + i * 0.26, 0.62 + i * 0.26));
    bar.style.transform = `scaleX(${Math.max(w, 0.001)})`;
  });
};
const resumeReset = (svg: SVGSVGElement) => {
  clearStyles(svg.querySelectorAll("[data-spine]"), [
    "strokeDasharray",
    "strokeDashoffset",
  ]);
  clearStyles(svg.querySelectorAll("[data-dot],[data-bar]"), ["transform"]);
};

export function IconResume({ className, "data-hovered": hovered }: P) {
  const svgRef = useIconAnimation(hovered, RESUME_DURATION, resumeFrame, resumeReset);
  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}>
        <path data-spine d="M4.5 2.9V15.1" fill="none" />
        <path data-bar style={{ ...BOX, transformOrigin: "0% 50%" }} d="M8.3 5.55h6.95" fill="none" />
        <path data-bar style={{ ...BOX, transformOrigin: "0% 50%" }} d="M8.3 12.45h4.6" fill="none" />
        <circle data-dot style={BOX} cx="4.5" cy="5.55" r="1.7" fill="currentColor" stroke="none" />
        <circle data-dot style={BOX} cx="4.5" cy="12.45" r="1.7" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/* 档案与户籍：箱盖轻提后落回 */
export function archiveLift(svg: SVGSVGElement): Animation[] {
  const lid = svg.querySelector<SVGRectElement>("rect");
  if (!lid) return [];
  lid.style.transformBox = "fill-box";
  return [
    lid.animate(
      [
        { transform: "translateY(0)" },
        { transform: "translateY(-45%)" },
        { transform: "translateY(0)" },
      ],
      { duration: 700, easing: "ease-in-out" },
    ),
  ];
}

/* 存档管理：档案箱描线入库 —— 箱体轮廓先描一圈，顶折线/封条/前棱随后依次补上（登记建档） */
export function packageDraw(svg: SVGSVGElement): Animation[] {
  const parts = Array.from(svg.querySelectorAll<SVGGeometryElement>("path, polyline"));
  // 本机 lucide package 实序：[箱体轮廓, 前棱(path), 顶折线(polyline), 封条斜线]——先描轮廓，折线/前棱/封条随后补上
  const order = [parts[0], parts[2], parts[1], parts[3]].filter(Boolean);
  const out: Animation[] = [];
  order.forEach((el, i) => {
    const len = el.getTotalLength();
    el.style.strokeDasharray = `${len}`;
    const anim = el.animate(
      [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
      {
        duration: i === 0 ? 420 : 180,
        delay: i === 0 ? 0 : 340 + (i - 1) * 80,
        easing: "cubic-bezier(0.65, 0, 0.35, 1)",
        fill: "backwards",
      },
    );
    anim.onfinish = () => {
      el.style.strokeDasharray = "";
      el.style.strokeDashoffset = "";
    };
    out.push(anim);
  });
  return out;
}

/* 家庭主要成员：主体先落位 → 旁边的人从右侧靠过来淡入 → 整体一起轻起伏 */
export function usersWave(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGPathElement>("path"));
  const head = svg.querySelector<SVGCircleElement>("circle");
  const body = paths[0];
  const sideHead = paths[1];
  const arm = paths[2];
  const out: Animation[] = [
    svg.animate(
      [
        { transform: "scale(1)" },
        { transform: "scale(1.06)" },
        { transform: "scale(1)" },
      ],
      { duration: 700, easing: "ease-out" },
    ),
  ];

  if (body) {
    body.style.transformBox = "fill-box";
    body.style.transformOrigin = "50% 100%";
    out.push(
      body.animate(
        [
          { transform: "translateY(1.2px) scaleY(0.9)" },
          { transform: "translateY(0) scaleY(1)" },
        ],
        { duration: 360, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)" },
      ),
    );
  }

  if (head) {
    head.style.transformBox = "fill-box";
    out.push(
      head.animate(
        [
          { transform: "translateY(-1px) scale(0.86)" },
          { transform: "translateY(0) scale(1)" },
        ],
        { duration: 400, delay: 70, easing: "cubic-bezier(0.34, 1.56, 0.64, 1)", fill: "backwards" },
      ),
    );
  }

  [sideHead, arm].forEach((el, i) => {
    if (!el) return;
    el.style.transformBox = "fill-box";
    out.push(
      el.animate(
        [
          { transform: "translateX(2.4px)", opacity: 0 },
          { transform: "translateX(0)", opacity: 1 },
        ],
        {
          duration: 380,
          delay: 150 + i * 90,
          easing: "cubic-bezier(0.215, 0.61, 0.355, 1)",
          fill: "backwards",
        },
      ),
    );
  });

  return out;
}

/* 材料库：账单落下 → 圆圈/圆点/顶线依次弹入 */
export function IconWallet({ className, "data-hovered": hovered }: P) {
  const DURATION = 600;
  const frame = (svg: SVGSVGElement, t: number) => {
    const bill = svg.querySelector<SVGRectElement>("[data-bill]");
    const circle = svg.querySelector<SVGCircleElement>("[data-circle]");
    const dots = svg.querySelectorAll<SVGCircleElement>("[data-dot]");
    const line = svg.querySelector<SVGLineElement>("[data-line]");
    // 顶线先擦出 → 账单从上方插入夹层（过冲压一下）→ 搭扣弹定、卡扣两点依次扣上
    const l = easeOut(segment(t, 0, 0.18));
    if (line) line.style.transform = `scaleX(${Math.max(l, 0.001)})`;
    const b = easeOutBack(segment(t, 0.08, 0.48));
    if (bill) {
      bill.style.opacity = String(Math.min(1, b * 2.5));
      bill.style.transform = `translateY(${(1 - b) * -4}px)`;
    }
    if (circle) circle.style.transform = `scale(${easeOutBack(segment(t, 0.42, 0.7))})`;
    dots.forEach((dot, i) => {
      const w = easeOutBack(segment(t, 0.58 + i * 0.12, 0.78 + i * 0.12));
      dot.style.transform = `scale(${Math.max(w, 0.001)})`;
    });
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-bill]"), ["opacity", "transform"]);
    clearStyles(svg.querySelectorAll("[data-circle],[data-dot],[data-line]"), ["transform"]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="currentColor">
        <rect data-bill style={BOX} height="10.5" width="14.5" fill="none" rx="2" ry="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x="1.75" y="4.75" />
        <circle data-circle style={BOX} cx="9" cy="10" fill="none" r="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <circle data-dot style={BOX} cx="4.25" cy="10" fill="currentColor" r=".75" stroke="none" />
        <circle data-dot style={BOX} cx="13.75" cy="10" fill="currentColor" r=".75" stroke="none" />
        <line data-line style={{ ...BOX, transformOrigin: "0% 50%" }} fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x1="3.75" x2="14.25" y1="1.75" y2="1.75" />
      </g>
    </svg>
  );
}

/* 档案：外框常驻，身体升起 → 头部落下回弹 → 星标弹出 */
export function IconUser({ className, "data-hovered": hovered }: P) {
  const DURATION = 600;
  const frame = (svg: SVGSVGElement, t: number) => {
    const body = svg.querySelector<SVGPathElement>("[data-body]");
    const head = svg.querySelector<SVGCircleElement>("[data-head]");
    const star = svg.querySelector<SVGPathElement>("[data-star]");
    // 人物从框底站起（蹲身弹起带过冲），星标从右上旋入盖章
    const b = easeOutBack(segment(t, 0.02, 0.42));
    if (body) {
      body.style.opacity = String(Math.min(1, b * 2));
      body.style.transform = `translateY(${3 * (1 - b)}px) scaleY(${0.55 + 0.45 * b})`;
    }
    const h = easeOutBack(segment(t, 0.22, 0.58));
    if (head) {
      head.style.opacity = h > 0 ? "1" : "0";
      head.style.transform = `translateY(${(1 - h) * 2.5}px) scale(${Math.max(h, 0.001)})`;
    }
    const s = easeOutBack(segment(t, 0.5, 0.92));
    if (star) {
      star.style.opacity = String(Math.min(1, s * 3));
      star.style.transform = `rotate(${(1 - s) * -120}deg) scale(${Math.max(s, 0.001)})`;
    }
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-body],[data-head],[data-star]"), [
      "opacity",
      "transform",
    ]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="currentColor">
        <path d="M10.266,2.75H4.75c-1.105,0-2,.896-2,2V13.25c0,1.104,.895,2,2,2H13.25c1.105,0,2-.896,2-2V7.688" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-body style={{ ...BOX, transformOrigin: "50% 100%" }} d="M5.126,15.25c.444-1.725,2.01-3,3.874-3s3.43,1.275,3.874,3" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <circle data-head style={BOX} cx="9" cy="7.75" fill="none" r="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-star style={BOX} d="M17.589,2.388l-1.515-.506-.505-1.515c-.164-.49-.975-.49-1.139,0l-.505,1.515-1.515,.506c-.245,.081-.41,.311-.41,.569s.165,.488,.41,.569l1.515,.506,.505,1.515c.082,.245,.312,.41,.57,.41s.487-.165,.57-.41l.505-1.515,1.515-.506c.245-.081,.41-.311,.41-.569s-.165-.487-.41-.569h0Z" fill="currentColor" stroke="none" />
      </g>
    </svg>
  );
}

/* AI 对话：两个气泡绕尖角摆尾，右泡略滞后 */
export function IconMsgs({ className, "data-hovered": hovered }: P) {
  const DURATION = 700;

  const frame = (svg: SVGSVGElement, t: number) => {
    const left = svg.querySelector<SVGPathElement>("[data-left]");
    const right = svg.querySelector<SVGPathElement>("[data-right]");
    // 对话点头：左泡先轻抬又落下，右泡稍迟应一下——双泡常显，幅度克制
    const liftL = Math.sin(Math.PI * segment(t, 0, 0.55));
    const liftR = Math.sin(Math.PI * segment(t, 0.3, 0.85));
    if (left) left.style.transform = `translateY(${-1.4 * liftL}px) scale(${1 + 0.04 * liftL})`;
    if (right) right.style.transform = `translateY(${-1.4 * liftR}px) scale(${1 + 0.04 * liftR})`;
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-left],[data-right]"), ["transform"]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5}>
        <path data-left style={{ ...BOX, transformOrigin: "0% 100%" }} d="M12.337,4.767c-1.095-1.806-3.074-3.017-5.34-3.017C3.547,1.75,.75,4.547,.75,7.998c0,1.136,.308,2.199,.839,3.117,.37,.695-.045,2.337-.839,3.13,1.077,.058,2.497-.428,3.13-.839,.421,.243,1.09,.566,1.964,.731,.112,.021,.232,.017,.346,.032" />
        <path data-right style={{ ...BOX, transformOrigin: "100% 100%" }} d="M12.75,7.246c2.485,0,4.5,2.015,4.5,4.5,0,.819-.222,1.584-.604,2.246-.267,.5,.033,1.683,.604,2.255-.776,.042-1.798-.309-2.255-.604-.303,.175-.785,.407-1.415,.527-.269,.051-.547,.078-.831,.078-2.486,0-4.5-2.015-4.5-4.5,0-2.486,2.015-4.5,4.5-4.5Z" />
      </g>
    </svg>
  );
}

/* 课程学习：常态两页摊开；每次悬停左页绕书脊向右翻一回，落定后仍是两页 */
export function IconBooks({ className, "data-hovered": hovered }: P) {
  const DURATION = 560;
  const frame = (svg: SVGSVGElement, t: number) => {
    const books = svg.querySelectorAll<SVGPathElement>("[data-book]");
    const n = books.length;
    books.forEach((book, i) => {
      // DOM 从右到左，反转后最左的书先抬
      const order = n - 1 - i;
      const from = order * 0.09;
      const local = segment(t, from, from + 0.55);
      const lift = Math.sin(local * Math.PI) * -1.8;
      book.style.transform = `translateY(${lift.toFixed(2)}px)`;
    });
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-book]"), ["transform"]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}>
        <path data-book d="m16 6 4 14" />
        <path data-book d="M12 6v14" />
        <path data-book d="M8 8v12" />
        <path data-book d="M4 4v16" />
      </g>
    </svg>
  );
}

/* 课程入口：常态两页摊开；悬停左页绕书脊向右翻一回 */
export function IconBookFlip({ className, "data-hovered": hovered }: P) {
  const DURATION = 600;
  const frame = (svg: SVGSVGElement, t: number) => {
    const leaf = svg.querySelector<SVGPathElement>("[data-leaf]");
    if (!leaf) return;
    const deg = easeInOut(t) * 180;
    const lift = Math.sin(t * Math.PI) * -1.2;
    leaf.style.transform = `perspective(120px) rotateY(${deg}deg) translateY(${lift}px)`;
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-leaf]"), ["transform"]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={2}>
        {/* 左页（静态） */}
        <path d="M12 6.5c-1.2-1.1-2.8-1.7-4.5-1.7h-3c-.8 0-1.5.7-1.5 1.5v10.2c0 .8.7 1.5 1.5 1.5h3c1.7 0 3.3.6 4.5 1.7" />
        {/* 右页（静态） */}
        <path d="M12 6.5c1.2-1.1 2.8-1.7 4.5-1.7h3c.8 0 1.5.7 1.5 1.5v10.2c0 .8-.7 1.5-1.5 1.5h-3c-1.7 0-3.3.6-4.5 1.7" />
        {/* 翻动页：左页的副本，静止时与左页重合，翻到 180° 时与右页重合 */}
        <path
          data-leaf
          style={{ ...BOX, transformOrigin: "100% 50%" }}
          d="M12 6.5c-1.2-1.1-2.8-1.7-4.5-1.7h-3c-.8 0-1.5.7-1.5 1.5v10.2c0 .8.7 1.5 1.5 1.5h3c1.7 0 3.3.6 4.5 1.7"
        />
      </g>
    </svg>
  );
}

/* 文件夹：普通描边文件夹（lucide Folder）；悬停时轻微缩放脉冲 */
export function IconFolderFile({
  className,
  "data-hovered": hovered,
}: P) {
  return (
    <PulseIcon icon={Folder} className={className} data-hovered={hovered} />
  );
}

/* 院校：招牌落下 → 门弹出 */
export function IconStore({ className, "data-hovered": hovered }: P) {
  const DURATION = 700;
  const frame = (svg: SVGSVGElement, t: number) => {
    const roof = svg.querySelector<SVGPathElement>("[data-roof]");
    const door = svg.querySelector<SVGPathElement>("[data-door]");
    // 雨棚先绷落 → 卷帘门从门槛拉起 → 整间店落定轻轻一稳
    const r = easeOutBack(segment(t, 0, 0.38));
    if (roof) roof.style.transform = `scaleY(${Math.max(r, 0.001)})`;
    const d = easeOutBack(segment(t, 0.28, 0.7));
    if (door) {
      door.style.opacity = String(Math.min(1, d * 2));
      door.style.transform = `scaleY(${Math.max(d, 0.001)})`;
    }
    const settle = Math.sin(Math.PI * segment(t, 0.72, 1));
    svg.style.transformBox = "fill-box";
    svg.style.transformOrigin = "50% 100%";
    svg.style.transform = `scale(${1 + 0.045 * settle})`;
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-roof],[data-door]"), ["opacity", "transform"]);
    svg.style.transform = "";
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="currentColor">
        <line fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x1="3.75" x2="3.75" y1="16.25" y2="9.5" />
        <line fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x1="14.25" x2="14.25" y1="9.5" y2="16.25" />
        <line fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x1="1.75" x2="16.25" y1="16.25" y2="16.25" />
        <path data-roof style={{ ...BOX, transformOrigin: "50% 0%" }} d="M13.668,1.75H4.331c-.359,0-.691,.193-.869,.505l-1.706,2.995c.475,1.031,1.51,1.75,2.72,1.75,.908,0,1.712-.412,2.262-1.049,.55,.637,1.354,1.049,2.262,1.049s1.711-.411,2.261-1.048c.55,.637,1.354,1.048,2.261,1.048,1.209,0,2.245-.719,2.72-1.75l-1.704-2.995c-.178-.312-.51-.505-.869-.505Z" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-door style={{ ...BOX, transformOrigin: "50% 100%" }} d="M7.25,16v-3c0-.966,.784-1.75,1.75-1.75h0c.966,0,1.75,.784,1.75,1.75v3" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
      </g>
    </svg>
  );
}

/* 经历：奖杯杯体弹出 → 双耳横向展开 → 底座升起 */
export function IconTrophy({ className, "data-hovered": hovered }: P) {
  const DURATION = 700;
  const frame = (svg: SVGSVGElement, t: number) => {
    const cup = svg.querySelector<SVGPathElement>("[data-cup]");
    const handles = svg.querySelectorAll<SVGPathElement>("[data-handle]");
    const base = svg.querySelector<SVGPathElement>("[data-base]");
    // 颁奖：奖杯从上方落到桌上压弹一下，双耳随之弹开，底座顶上托住
    const fall = easeOut(segment(t, 0, 0.32));
    const squash = 1 - 0.16 * Math.sin(Math.PI * segment(t, 0.3, 0.6));
    if (cup) {
      cup.style.opacity = String(Math.min(1, fall * 4));
      cup.style.transform = `translateY(${4 * (1 - fall)}px) scaleY(${squash})`;
    }
    handles.forEach((h, i) => {
      const w = easeOutBack(segment(t, 0.34 + i * 0.08, 0.62 + i * 0.08));
      h.style.transform = `scaleX(${Math.max(w, 0.001)})`;
    });
    const b = easeOutBack(segment(t, 0.52, 0.84));
    if (base) base.style.transform = `translateY(${2 * (1 - b)}px)`;
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-cup],[data-handle],[data-base]"), [
      "opacity",
      "transform",
    ]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="currentColor">
        <path data-base style={BOX} d="M9.5 11.75C9.5 11.75 9.5 14.688 13.25 15.75H4.75C8.5 14.688 8.5 11.75 8.5 11.75" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-handle style={BOX} d="M5.286 9C1.469 9 1.74999 3.75 1.74999 3.75H4.42949" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-handle style={BOX} d="M12.714 9C16.532 9 16.25 3.75 16.25 3.75H13.5705" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
        <path data-cup style={{ ...BOX, transformOrigin: "50% 92%" }} d="M13.75 2.25C13.1562 8.159 11.583 11.4958 9.23749 11.75H8.76251C6.41701 11.4958 4.8438 8.159 4.25 2.25H13.75Z" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
      </g>
    </svg>
  );
}

/* 导师：名片被放下再填写——外框落下带过冲回弹，头像弹出定住，胸线展开，两行依次擦出 */
const ADVISOR_DURATION = 600;
const advisorFrame = (svg: SVGSVGElement, t: number) => {
  const card = svg.querySelector<SVGRectElement>("[data-card]");
  const head = svg.querySelector<SVGCircleElement>("[data-head]");
  const shoulder = svg.querySelector<SVGPathElement>("[data-shoulder]");
  const lines = svg.querySelectorAll<SVGPathElement>("[data-line]");

  if (card) {
    card.style.opacity = String(easeOut(segment(t, 0, 0.22)));
    const drop = easeOutBack(segment(t, 0, 0.4));
    card.style.transform = `translateY(${2.5 * (1 - drop)}px)`;
  }

  const h = easeOutBack(segment(t, 0.34, 0.62));
  if (head) {
    head.style.transform = `translateY(${-1.2 * (1 - h)}px) scale(${Math.max(h, 0.001)})`;
  }

  const s = easeOutBack(segment(t, 0.46, 0.74));
  if (shoulder) {
    shoulder.style.opacity = String(Math.min(s, 1));
    shoulder.style.transform = `scaleY(${Math.max(s, 0.001)})`;
  }

  lines.forEach((line, i) => {
    const w = easeOutBack(segment(t, 0.56 + i * 0.12, 0.84 + i * 0.12));
    line.style.transform = `scaleX(${Math.max(w, 0.001)})`;
  });
};
const advisorReset = (svg: SVGSVGElement) => {
  clearStyles(svg.querySelectorAll("[data-card]"), ["opacity", "transform"]);
  clearStyles(svg.querySelectorAll("[data-head],[data-shoulder],[data-line]"), [
    "opacity",
    "transform",
  ]);
};

export function IconAdvisor({ className, "data-hovered": hovered }: P) {
  const svgRef = useIconAnimation(hovered, ADVISOR_DURATION, advisorFrame, advisorReset);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g
        stroke="currentColor"
        strokeWidth={1.6}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <rect data-card style={BOX} x="2" y="4.5" width="20" height="15" rx="3" />
        <circle data-head style={BOX} cx="8.6" cy="10.6" r="2.1" />
        <path
          data-shoulder
          style={{ ...BOX, transformOrigin: "50% 100%" }}
          d="M5.5 16.3c.4-1.45 1.65-2.2 3.1-2.2s2.7.75 3.1 2.2"
        />
        <path data-line style={{ ...BOX, transformOrigin: "0% 50%" }} d="M14.4 10.2h4.6" />
        <path data-line style={{ ...BOX, transformOrigin: "0% 50%" }} d="M14.4 14.1h3.1" />
      </g>
    </svg>
  );
}

/* 预推免：闪电自上而下浮现——顶部先显影整条刷出，刷的同时轻轻落位并定住 */
const PRE_DURATION = 700;
const preFrame = (svg: SVGSVGElement, t: number) => {
  const reveal = svg.querySelector<SVGRectElement>("[data-reveal]");
  const bolt = svg.querySelector<SVGPathElement>("[data-bolt]");
  if (!reveal || !bolt) return;
  // 闪电劈落：遮罩快速下扫，闪电带角度砸下，落定闪一下
  const sweep = easeOut(segment(t, 0, 0.5));
  reveal.setAttribute("height", `${24 * sweep}`);
  const strike = easeOutBack(segment(t, 0.05, 0.6));
  const flash = Math.sin(Math.PI * segment(t, 0.6, 0.9));
  bolt.style.opacity = String(Math.min(1, 0.5 + strike));
  bolt.style.transform = `translateY(${(1 - strike) * -5}px) rotate(${(1 - strike) * -7}deg) scale(${(1 - 0.1 * (1 - strike)) * (1 + 0.12 * flash)})`;
};
const preReset = (svg: SVGSVGElement) => {
  const reveal = svg.querySelector<SVGRectElement>("[data-reveal]");
  if (reveal) reveal.setAttribute("height", "24");
  clearStyles(svg.querySelectorAll("[data-bolt]"), ["opacity", "transform"]);
};

export function IconPre({ className, "data-hovered": hovered }: P) {
  const clipId = useId();
  const svgRef = useIconAnimation(hovered, PRE_DURATION, preFrame, preReset);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <defs>
        <clipPath id={clipId}>
          <rect data-reveal x="0" y="0" width="24" height="24" />
        </clipPath>
      </defs>
      <path
        data-bolt
        clipPath={`url(#${clipId})`}
        style={{ transformBox: "fill-box", transformOrigin: "50% 50%" }}
        d="M15.914 4a1.5 1.5 0 00-2.474-1.561l-9 9A1.5 1.5 0 005.5 14h4.002a.5.5 0 01.471.666L8.086 20a1.5 1.5 0 002.475 1.56l9-9A1.5 1.5 0 0018.5 10h-3.997a.5.5 0 01-.472-.667z"
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* 九推：旗面被风兜起——以旗帜轮廓为基准叠加行波，贴杆端固定、自由端摆幅最大 */
const JIU_DURATION = 700;
/** 旗面静止轮廓：窄而高的旗子，旗杆上下都露出来，整体显得修长 */
const FLAG_CLOTH =
  "M4 3.4C6.1 1.9 8.3 1.9 10.3 3.2C11.7 4.1 13.6 4.1 15.4 3.1L15.4 16.2C13.6 17.2 11.7 17.2 10.3 16.3C8.3 15 6.1 15 4 16.5Z";
const CLOTH_X0 = 4;
const CLOTH_W = 11.4;
const CLOTH_SAMPLES = 80;
const clothCache = new WeakMap<SVGPathElement, { x: number; y: number; u: number }[]>();

/** 沿静止轮廓等距取样，u 为到旗杆（x=4）的归一化距离，用作摆幅权重 */
function clothBase(el: SVGPathElement) {
  const cached = clothCache.get(el);
  if (cached) return cached;
  const total = el.getTotalLength();
  const pts: { x: number; y: number; u: number }[] = [];
  for (let i = 0; i <= CLOTH_SAMPLES; i++) {
    const p = el.getPointAtLength((total * i) / CLOTH_SAMPLES);
    pts.push({ x: p.x, y: p.y, u: Math.min(Math.max((p.x - CLOTH_X0) / CLOTH_W, 0), 1) });
  }
  clothCache.set(el, pts);
  return pts;
}

/** 整面随风上下摆（枢轴贴在杆上）+ 沿旗面滚动的行波，二者叠加成飘扬 */
const CLOTH_WAVES = 2;
const jiuFrame = (svg: SVGSVGElement, t: number) => {
  const cloth = svg.querySelector<SVGPathElement>("[data-cloth]");
  if (!cloth) return;
  const base = clothBase(cloth);
  const progress = segment(t, 0, 0.95);
  const phase = 0.4 + easeOut(progress) * Math.PI * 3.4;
  const amp = 2 * Math.sin(Math.PI * progress);
  const swing = Math.sin(phase - 0.7);
  cloth.setAttribute(
    "d",
    `${base
      .map((p, i) => {
        const w = Math.sin((p.u * Math.PI) / 2) ** 0.45;
        const angle = phase + p.u * Math.PI * CLOTH_WAVES;
        const x = p.x - amp * 0.5 * w * Math.cos(angle);
        const y = p.y + amp * (0.25 * p.u * swing + 1.15 * w * Math.sin(angle));
        return `${i === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`;
      })
      .join("")}Z`,
  );
  const pole = svg.querySelector<SVGPathElement>("[data-pole]");
  if (pole) {
    pole.style.transform = `translateY(${1.2 * (1 - easeOut(segment(t, 0, 0.2)))}px)`;
  }
};
const jiuReset = (svg: SVGSVGElement) => {
  svg.querySelector("[data-cloth]")?.setAttribute("d", FLAG_CLOTH);
  clearStyles(svg.querySelectorAll("[data-pole]"), ["transform"]);
};

export function IconJiu({ className, "data-hovered": hovered }: P) {
  const svgRef = useIconAnimation(hovered, JIU_DURATION, jiuFrame, jiuReset);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g
        transform="translate(2.3 0)"
        stroke="currentColor"
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path data-pole d="M4 22.4V1.8" />
        <path data-cloth d={FLAG_CLOTH} />
      </g>
    </svg>
  );
}

/* 经历库：清单一格格落定 —— 三条文案行错峰从左擦出，两根勾号随后依次描出，整体轻微上提 */
export function listCheckDraw(svg: SVGSVGElement): Animation[] {
  const paths = Array.from(svg.querySelectorAll<SVGGeometryElement>("path"));
  if (paths.length < 5) return [];
  const lines = paths.slice(0, 3);
  const checks = paths.slice(3, 5);
  const out: Animation[] = [
    svg.animate(
      [
        { transform: "scale(1) translateY(0)" },
        { transform: "scale(1.06) translateY(-0.4px)" },
        { transform: "scale(1) translateY(0)" },
      ],
      { duration: 700, easing: "ease-out" },
    ),
  ];

  lines.forEach((el, i) => {
    el.style.transformBox = "fill-box";
    el.style.transformOrigin = "0% 50%";
    out.push(
      el.animate(
        [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
        {
          duration: 300,
          delay: i * 90,
          easing: "cubic-bezier(0.34, 1.56, 0.64, 1)",
          fill: "backwards",
        },
      ),
    );
  });

  checks.forEach((el, i) => {
    const len = el.getTotalLength();
    el.style.strokeDasharray = `${len}`;
    const anim = el.animate(
      [{ strokeDashoffset: len }, { strokeDashoffset: 0 }],
      {
        duration: 280,
        delay: 180 + i * 150,
        easing: "cubic-bezier(0.65, 0, 0.35, 1)",
        fill: "backwards",
      },
    );
    anim.onfinish = () => {
      el.style.strokeDasharray = "";
      el.style.strokeDashoffset = "";
    };
    out.push(anim);
  });

  return out;
}

/* AI 中心：主星火弹出 + 小星闪烁 */
export function IconSpark({ className, "data-hovered": hovered }: P) {
  const DURATION = 600;
  const frame = (svg: SVGSVGElement, t: number) => {
    const main = svg.querySelector<SVGPathElement>("[data-main]");
    const minor = svg.querySelector<SVGPathElement>("[data-minor]");
    // 主星转体绽放（四角星转 90° 与原状重合，读作「闪了一下」），小星从左上飞入落位再闪一下
    const p = easeOutBack(segment(t, 0, 0.5));
    if (main) main.style.transform = `rotate(${90 * p}deg) scale(${0.55 + 0.45 * p})`;
    const q = easeOut(segment(t, 0.3, 0.68));
    if (minor) {
      const twinkle = Math.sin(segment(t, 0.68, 1) * Math.PI);
      minor.style.transform = `translate(${(1 - q) * -3}px, ${(1 - q) * -3}px) scale(${(0.4 + 0.6 * q) * (1 + 0.35 * twinkle)}) rotate(${20 * twinkle}deg)`;
      minor.style.opacity = String(0.85 * Math.min(1, q * 2));
    }
  };
  const reset = (svg: SVGSVGElement) => {
    clearStyles(svg.querySelectorAll("[data-main],[data-minor]"), ["opacity", "transform"]);
  };
  const svgRef = useIconAnimation(hovered, DURATION, frame, reset);

  return (
    <svg
      viewBox="0 0 18 18"
      fill="none"
      className={className ?? "size-5 text-content-default"}
      style={overflowVisible}
      ref={svgRef}
    >
      <g fill="currentColor">
        <path
          data-main
          style={BOX}
          d="M7.4,1.9l1.32,3.82c.06.18.2.32.38.38l3.82,1.32c.51.18.51.89,0,1.07l-3.82,1.32c-.18.06-.32.2-.38.38l-1.32,3.82c-.18.51-.89.51-1.07,0l-1.32-3.82c-.06-.18-.2-.32-.38-.38l-3.82-1.32c-.51-.18-.51-.89,0-1.07l3.82-1.32c.18-.06.32-.2.38-.38l1.32-3.82c.18-.51.89-.51,1.07,0Z"
          stroke="none"
        />
        <path
          data-minor
          style={BOX}
          d="M13.9,10.8l.55,1.6c.06.18.2.32.38.38l1.6.55c.36.13.36.63,0,.75l-1.6.55c-.18.06-.32.2-.38.38l-.55,1.6c-.13.36-.63.36-.75,0l-.55-1.6c-.06-.18-.2-.32-.38-.38l-1.6-.55c-.36-.13-.36-.63,0-.75l1.6-.55c.18-.06.32-.2.38-.38l.55-1.6c.13-.36.63-.36.75,0Z"
          stroke="none"
          opacity={0.85}
        />
      </g>
    </svg>
  );
}

export function IconSidebar({ className }: P) {
  return svg(className, <g fill="currentColor">
    <path d="M4,2.75H14.25c1.105,0,2,.895,2,2V13.25c0,1.105-.895,2-2,2H4" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} />
    <rect height="12.5" width="4.5" fill="none" rx="2" ry="2" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} x="1.75" y="2.75" />
  </g>);
}

/** 新对话图标：圆圈加号带左下对话尾巴（照抄 DeepSeek 侧栏按钮的原始 path，viewBox 16） */
export function IconNewChat({ className }: P) {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16" fill="none" className={className ?? "size-5 text-content-default"}>
      <path
        fill="currentColor"
        d="M8 0.599609C3.91309 0.599609 0.599609 3.91309 0.599609 8C0.599609 9.13376 0.855461 10.2098 1.3125 11.1719L1.5918 11.7588L2.76562 11.2012L2.48633 10.6143C2.11034 9.82278 1.90039 8.93675 1.90039 8C1.90039 4.63106 4.63106 1.90039 8 1.90039C11.3689 1.90039 14.0996 4.63106 14.0996 8C14.0996 11.3689 11.3689 14.0996 8 14.0996C7.31041 14.0996 6.80528 14.0514 6.35742 13.9277C5.91623 13.8059 5.49768 13.6021 4.99707 13.2529C4.26492 12.7422 3.21611 12.5616 2.35156 13.1074L2.33789 13.1162L2.32422 13.126L1.58789 13.6436L2.01953 14.9297L3.0459 14.207C3.36351 14.0065 3.83838 14.0294 4.25293 14.3184C4.84547 14.7317 5.39743 15.011 6.01172 15.1807C6.61947 15.3485 7.25549 15.4004 8 15.4004C12.0869 15.4004 15.4004 12.0869 15.4004 8C15.4004 3.91309 12.0869 0.599609 8 0.599609ZM7.34473 4.93945V7.34961H4.93945V8.65039H7.34473V11.0605H8.64551V8.65039H11.0605V7.34961H8.64551V4.93945H7.34473Z"
      />
    </svg>
  );
}
