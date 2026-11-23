"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { DomFind } from "./find";
import { ZoomBar, clampZoom, useCtrlWheelZoom, ZOOM_STEP } from "./zoom-bar";
import "./preview.css";

/**
 * 「色块 + 白字」徽章由两个独立浮动元素组成（色块无文字、白字在文本框里）。
 * 引擎把两者的 posOffset 都按 Word 精确落位（实测逐锚点核对），唯一残差是字体度量层：
 * Chrome 与 Word 对同字体的基线/行盒约定不同，白字字框相对色块会偏 1~2px，极端字体栈下
 * 可能探出色块顶端。把白字行盒在色块内竖直居中即可消除裁切（Word 本身也近似居中）。
 * 每一轮都按「目标位移 = 现有位移 + 实测残差」重算总位移并整体覆盖，收敛（<0.3px）即
 * 清掉 transform——引擎排版暂态期间的中间值不会残留，幂等可反复调用。
 * 文本框自己的外框 shape 同样渲染成 span[role=img]，且常比真色块更靠近文字，必须剔除。
 */
function alignBadgeText(root: HTMLElement) {
  root.querySelectorAll<HTMLElement>("section.docx").forEach((section) => {
    const pills: HTMLElement[] = [];
    section.querySelectorAll<HTMLElement>("span[role='img']").forEach((el) => {
      if ((el.textContent ?? "").trim()) return;
      if (el.querySelector(".docx-shape-textbox")) return;
      if (window.getComputedStyle(el).backgroundColor === "rgba(0, 0, 0, 0)") return;
      pills.push(el);
    });
    if (!pills.length) return;
    section.querySelectorAll<HTMLElement>(".docx-shape-textbox").forEach((tb) => {
      const label = (tb.textContent ?? "").trim();
      if (!label || label.length > 12) return;
      const span = [...tb.querySelectorAll("span")].find((s) => (s.textContent ?? "").trim());
      const color = span && /rgba?\((\d+), (\d+), (\d+)/.exec(window.getComputedStyle(span).color);
      // 只对浅色字生效，避免误伤色块旁的普通深色文字
      if (!color || Math.min(+color[1], +color[2], +color[3]) < 230) return;
      const p = tb.querySelector("p");
      if (!p) return;
      const range = document.createRange();
      range.selectNodeContents(p);
      const line = range.getClientRects()[0];
      if (!line) return;
      const zoomAcc = (el: HTMLElement) => {
        let acc = 1;
        for (let n: HTMLElement | null = el; n; n = n.parentElement) {
          const v = parseFloat(window.getComputedStyle(n).zoom || "1");
          if (!Number.isNaN(v)) acc *= v;
        }
        return acc || 1;
      };
      const cx = line.left + line.width / 2;
      const cy = line.top + line.height / 2;
      const pill = pills
        .map((el) => ({ el, r: el.getBoundingClientRect() }))
        .filter(({ r }) => Math.abs(r.x + r.width / 2 - cx) < 60 && Math.abs(r.y + r.height / 2 - cy) < 45)
        .sort(
          (a, b) =>
            Math.hypot(a.r.x + a.r.width / 2 - cx, a.r.y + a.r.height / 2 - cy) -
            Math.hypot(b.r.x + b.r.width / 2 - cx, b.r.y + b.r.height / 2 - cy),
        )[0];
      if (!pill) return;
      const prev = parseFloat(/translateY\((-?[\d.]+)px\)/.exec(tb.style.transform)?.[1] ?? "0") || 0;
      // 实测残差里已含现有位移（矩形随 transform 移动），目标总位移 = 现有 + 残差
      const total = prev + (pill.r.y + pill.r.height / 2 - cy) / zoomAcc(tb);
      if (Math.abs(total) < 0.3) {
        if (prev) tb.style.transform = "";
        return;
      }
      tb.style.transform = `translateY(${total.toFixed(2)}px)`;
    });
  });
}

/**
 * docx 在线预览：@file-viewer/docx（Flyfish 的 DOCX 引擎）按 Word 排版渲染，支持浮动文本框与绘图锚点。
 * 引擎经 scripts/patch-docx-engine.mjs 打过 Word 规则补丁（正文行网格向上凑整格）。
 * src 只要能取到 .docx 原始字节即可（材料库、院校附件各走各的下载接口）。
 * .doc 走 components/doc-preview.tsx（浏览器里直接解析二进制，不经转换）。
 */
export function DocxPreview({ src, className }: { src: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [zoom, setZoom] = useState(1);
  const stepZoom = useCallback(
    (dir: 1 | -1) => setZoom((current) => clampZoom(current + dir * ZOOM_STEP)),
    [],
  );
  useCtrlWheelZoom(scrollRef, state === "ok", stepZoom);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const { renderAsync } = await import("@file-viewer/docx");
        if (!alive || !ref.current) return;
        ref.current.innerHTML = "";
        await renderAsync(buf, ref.current, undefined, {
          inWrapper: true,
          ignoreLastRenderedPageBreak: false,
          experimental: true,
          strictWordCompatibility: true,
          awaitLayout: true,
        });
        // 引擎会把 Word 对象名（文本框 77 / 直接连接符 38 等）写成 HTML title，悬停会弹系统提示；只保留内容本身
        ref.current.querySelectorAll("[title]").forEach((el) => el.removeAttribute("title"));
        // 引擎只认显式声明的文本框 insets；OOXML 里省略时 Word 默认 tIns/bIns=0.05in、lIns/rIns=0.1in。
        // 同一版面混用「声明」与「省略」的文本框会错位几像素（模板的对齐依赖默认值），按 Word 规则兜底
        ref.current
          .querySelectorAll<HTMLElement>(".docx-shape-textbox")
          .forEach((el) => {
            if (!el.closest("foreignObject")) return;
            const cs = window.getComputedStyle(el);
            const zero = ["Top", "Right", "Bottom", "Left"].every(
              (side) => cs.getPropertyValue(`padding-${side.toLowerCase()}`) === "0px",
            );
            if (zero) el.style.padding = "0.05in 0.1in";
          });
        if (alive) setState("ok");
      } catch {
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [src]);

  // 徽章对齐要量真实矩形，等 state 翻成 ok、内容 div 摘掉 hidden 之后再跑。引擎的排版
  // pass（行网格、锚点定位）分多轮异步落定，期间矩形是中间值，用 MutationObserver 追踪
  // 其改动逐轮重算（绝对目标语义，暂态值不会被记住）；CSS zoom 不触发内部 mutation，
  // 由低频 tick 兜住缩放后的重对齐
  useEffect(() => {
    if (state !== "ok" || !ref.current) return;
    const root = ref.current;
    let timerId = 0;
    let queued = false;
    const align = () => {
      queued = false;
      alignBadgeText(root);
    };
    // setTimeout 去抖而非 rAF：无头验证环境 rAF 可能不跑
    const schedule = () => {
      if (queued) return;
      queued = true;
      timerId = window.setTimeout(align, 50);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(root, { subtree: true, childList: true, attributes: true, attributeFilter: ["style", "class"] });
    const timer = window.setInterval(schedule, 500);
    schedule();
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      window.clearTimeout(timerId);
    };
  }, [state]);

  return (
    <div className={cn("flex h-full flex-col", className)}>
      <div ref={scrollRef} className="preview-docx min-h-0 flex-1 overflow-auto scroll-inset-b bg-neutral-100 p-6">
        {state === "loading" ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px] text-neutral-500">
            <Loader2 size={14} className="animate-spin" />
            正在解析文档…
          </div>
        ) : state === "error" ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 text-[13px] text-neutral-500">
            <span>解析失败，请下载查看</span>
          </div>
        ) : null}
        <div
          ref={ref}
          style={{ zoom }}
          className={cn("mx-auto w-fit min-w-[60%]", state !== "ok" && "hidden")}
        />
      </div>
      <DomFind targetRef={scrollRef} />
      <ZoomBar zoom={zoom} onChange={setZoom} />
    </div>
  );
}
