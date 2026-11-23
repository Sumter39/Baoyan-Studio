"use client";

import { useEffect, useRef } from "react";

/**
 * 全站原生 title 悬停卡：悬停那一刻把 title 转成统一样式的浮动卡片。
 * - 不做全局预转换（会抢在流式内容水合前改 DOM，触发 hydration 属性不匹配）；
 *   而是悬停时剥下 title 换成 data-tt + aria-label（原生气泡来不及弹出），自愈且对水合零干扰
 * - 卡片全站唯一实例（layout 挂载），各板块按钮只管写 title，不用各自接组件
 */
export function TitleCards() {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const card = ref.current;
    if (!card) return;
    let current: Element | null = null;
    let showTimer = 0;

    const place = (el: HTMLElement) => {
      const text = el.dataset.tt ?? "";
      if (!text) return;
      card.textContent = text;
      const r = el.getBoundingClientRect();
      if (r.width === 0 && r.height === 0) {
        hide();
        return;
      }
      const cw = card.offsetWidth;
      const ch = card.offsetHeight;
      // 默认悬在元素上方居中；元素声明 data-tt-side="bottom" 时强制下方（如聊天动作行，对齐 ZCode side:bottom）；
      // 顶部放不下也改到下方
      const below = el.dataset.ttSide === "bottom" || r.top < ch + 12;
      const left = Math.max(8, Math.min(r.left + r.width / 2 - cw / 2, window.innerWidth - cw - 8));
      card.style.left = `${left}px`;
      card.style.top = below ? `${r.bottom + 6}px` : `${r.top - ch - 6}px`;
      card.classList.remove("invisible", "scale-95", "opacity-0");
      card.classList.add("visible", "scale-100", "opacity-100");
    };
    const hide = () => {
      current = null;
      card.classList.add("invisible", "scale-95", "opacity-0");
      card.classList.remove("visible", "scale-100", "opacity-100");
    };
    const convert = (el: HTMLElement) => {
      const t = el.getAttribute("title");
      if (t == null) return;
      // title 在场 = React 刚写入的最新文案（如 编辑↔完成 随状态切换），直接覆盖旧值防 aria-label 失步
      el.setAttribute("aria-label", t);
      el.dataset.tt = t;
      el.removeAttribute("title");
    };
    const onOver = (e: MouseEvent) => {
      const t = (e.target as Element | null)?.closest?.("[title], [data-tt]");
      window.clearTimeout(showTimer);
      if (!t || !(t instanceof HTMLElement)) {
        hide();
        return;
      }
      // iframe 的 title 是内嵌文档的无障碍名称，不是图标提示；转成浮卡会一直压在内嵌页面上
      if (t.tagName === "IFRAME") {
        hide();
        return;
      }
      if (t.hasAttribute("title")) convert(t);
      if (!t.dataset.tt) {
        hide();
        return;
      }
      current = t;
      showTimer = window.setTimeout(() => {
        if (current === t) place(t);
      }, 150);
    };
    const hideNow = () => {
      window.clearTimeout(showTimer);
      hide();
    };
    document.addEventListener("mouseover", onOver, true);
    document.addEventListener("mousedown", hideNow, true);
    window.addEventListener("scroll", hideNow, true);
    window.addEventListener("blur", hideNow);
    return () => {
      document.removeEventListener("mouseover", onOver, true);
      document.removeEventListener("mousedown", hideNow, true);
      window.removeEventListener("scroll", hideNow, true);
      window.removeEventListener("blur", hideNow);
    };
  }, []);

  return (
    <div
      ref={ref}
      className="pointer-events-none fixed z-[100] invisible max-w-xs scale-95 rounded-lg bg-white px-2.5 py-1 text-xs leading-4 text-[#404040] opacity-0 shadow-[0_6px_22px_rgba(0,0,0,0.13)] transition-[opacity,transform,scale,visibility] duration-150 ease-out"
      role="tooltip"
    />
  );
}
