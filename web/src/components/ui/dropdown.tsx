"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";

export type DropdownSection = { label: string; options: string[] };

/** 级联里上一级未选时的死框：空置 + 虚线灰底，与可用的下拉框明显区分 */
export function LockedSlot() {
  return (
    <div
      title="先选择上一级"
      className="flex h-9 w-full cursor-not-allowed items-center rounded-md border border-dashed border-neutral-300 bg-neutral-100"
    />
  );
}

/** 键控选项：显示 label、提交 value（如导师按 id 选择）；纯字符串 = label/value 相同 */
export type DropdownOption = string | { value: string; label: string };

/** 值的一级前缀（如「论文 · 专利 · 竞赛/xxx」里的分类） */
const leafOf = (v: string) => (v.includes("/") ? v.slice(v.indexOf("/") + 1) : v);

/** 空字符串选项显示为「（无）」，点它即清空 */
const labelOf = (v: string) => (v === "" ? "（无）" : v);

/** 弹出面板的横向裁剪边界：最近 overflow 非 visible 的祖先（面板不许伸出它），没有就用视口 */
const clipBounds = (el: HTMLElement) => {
  let node = el.parentElement;
  while (node && node !== document.body) {
    if (getComputedStyle(node).overflowX !== "visible") {
      const r = node.getBoundingClientRect();
      return { left: r.left, right: r.right };
    }
    node = node.parentElement;
  }
  return { left: 0, right: window.innerWidth };
};

/** 悬停瞬间量文本是否被截断：截断才挂 title（TitleCards 悬浮卡监听到 title 才会出全文卡），
 *  完整可见的短值（如「3 分钟」）什么都不挂；顺带清掉上次转换残留的 data-tt 防残影 */
function hoverClipTitle(e: { currentTarget: HTMLElement }, text: string, measure?: Element | null) {
  const el = e.currentTarget;
  const m = measure ?? el;
  if (m.scrollWidth > m.clientWidth) el.setAttribute("title", text);
  else {
    el.removeAttribute("title");
    delete el.dataset.tt;
  }
}

/**
 * 应用统一下拉框：白底圆角 + 右侧箭头 + 悬浮选项面板（双击字段或点箭头展开）。
 * 传 sections 时改为级联：面板只列一级分组，点分组后在右侧弹出该组的选项。
 */
export function Dropdown({
  value,
  options = [],
  placeholder,
  disabled,
  invalid,
  onChange,
  sections,
  searchable,
  allowCustom,
}: {
  value: string;
  options?: readonly DropdownOption[];
  placeholder: string;
  disabled?: boolean;
  /** 必填校验未过的冒红边框 */
  invalid?: boolean;
  onChange: (v: string) => void;
  /** 级联目录；传入时忽略 options，值为「一级/末级」 */
  sections?: DropdownSection[];
  /** 扁平模式下顶部带搜索框 */
  searchable?: boolean;
  /** 搜索无匹配时允许把输入值直接作为自定义选项采纳 */
  allowCustom?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const opts = options.map((o) => (typeof o === "string" ? { value: o, label: o } : o));
  const [active, setActive] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  /** 扁平面板：翻向 + 收窄上限，按裁剪祖先量（面板不许伸出所在容器，视口只是兜底） */
  const [fit, setFit] = useState<{ flip: boolean; maxW: number | null }>({ flip: false, maxW: null });
  /** 级联：主列锚向 + 二级列侧向与收窄 */
  const [casc, setCasc] = useState<{ anchor: "left" | "right"; subLeft: boolean; subMax: number | null; primaryMax: number | null }>({
    anchor: "left",
    subLeft: false,
    subMax: null,
    primaryMax: null,
  });
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const cascade = Boolean(sections?.length);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  // 展开时定位到当前值所在的一级分类；没有值时从一级重新选起
  useEffect(() => {
    if (!open) return;
    setQuery("");
    const idx = value.indexOf("/");
    const cat = idx > 0 ? value.slice(0, idx) : null;
    setActive(cat && sections?.some((s) => s.label === cat) ? cat : null);
    // 只在展开瞬间定位，展开期间切换分类不被 value 拉回
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 面板滚到当前选中项。带吸顶搜索框的扁平面板不能用 scrollIntoView——
  // 它会把选中项滚到吸顶搜索框底下被盖住（bug 来源），改用手动对齐：选中项顶到搜索框下方
  useEffect(() => {
    if (!open) return;
    const panel = ref.current?.querySelector<HTMLElement>("[data-options-panel]");
    const sel = ref.current?.querySelector<HTMLElement>('[data-selected="true"]');
    if (!sel) return;
    if (!panel) {
      sel.scrollIntoView({ block: "nearest" });
      return;
    }
    const sticky = panel.querySelector<HTMLElement>("[data-sticky]");
    const stickyH = sticky ? sticky.offsetHeight : 0;
    const pr = panel.getBoundingClientRect();
    const sr = sel.getBoundingClientRect();
    if (sr.top >= pr.top + stickyH && sr.bottom <= pr.bottom) return;
    panel.scrollTop += sr.top - (pr.top + stickyH) - 4;
  }, [open, active, value]);

  // 扁平面板展开后按裁剪祖先量一次（重开复位）：右侧放不下翻到左侧，两侧都放不下
  // 就收窄到较宽一侧（选项截断，悬停 title 看全文）。搜索框焦点必须 preventScroll：
  // autoFocus 会让浏览器横向滚动 overflow-hidden 的祖先容器去露出输入框，
  // 整个容器内容随之左移被裁——是右栏整体错位的根源
  useLayoutEffect(() => {
    if (!open || cascade) {
      setFit({ flip: false, maxW: null });
      return;
    }
    const el = panelRef.current;
    const root = ref.current;
    if (!el || !root) return;
    const trig = root.getBoundingClientRect();
    const clip = clipBounds(el);
    const w = el.getBoundingClientRect().width;
    const roomR = clip.right - 8 - trig.left;
    const roomL = trig.right - 8 - clip.left;
    if (w <= roomR) setFit({ flip: false, maxW: null });
    else if (w <= roomL) setFit({ flip: true, maxW: null });
    else setFit({ flip: roomL > roomR, maxW: Math.max(roomL, roomR) });
    el.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // 级联同款治理：主列右侧放不下先锚到触发框右侧；二级列在主列右侧放不下时
  // 翻到主列左侧，两侧都放不下按较宽一侧收窄。主列位置在二级列展开后不动
  useLayoutEffect(() => {
    if (!open || !cascade) {
      setCasc({ anchor: "left", subLeft: false, subMax: null, primaryMax: null });
      return;
    }
    const root = ref.current;
    const primary = primaryRef.current;
    if (!root || !primary) return;
    const sub = active ? subRef.current : null;
    const trig = root.getBoundingClientRect();
    const clip = clipBounds(primary);
    const p = primary.getBoundingClientRect().width;
    const s = sub ? sub.getBoundingClientRect().width : 0;
    const roomR = clip.right - 8 - trig.left;
    const roomL = trig.right - 8 - clip.left;
    let anchor: "left" | "right" = "left";
    let primaryMax: number | null = null;
    if (p > roomR) {
      anchor = "right";
      if (p > roomL) primaryMax = Math.max(120, roomL);
    }
    const primaryLeft = anchor === "left" ? trig.left : trig.right - p;
    const primaryRight = primaryLeft + p;
    const roomSubR = clip.right - 8 - (primaryRight + 4);
    const roomSubL = primaryLeft - 4 - 8 - clip.left;
    let subLeft = false;
    let subMax: number | null = null;
    if (sub && s > roomSubR) {
      if (s <= roomSubL) {
        subLeft = true;
      } else if (roomSubL >= roomSubR) {
        subLeft = true;
        subMax = Math.max(120, roomSubL);
      } else {
        subMax = Math.max(120, roomSubR);
      }
    }
    setCasc({ anchor, subLeft, subMax, primaryMax });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active]);

  // 选中值完整显示「一级/末级」，与「对应奖励」的 奖励库/名称 保持同一种写法；
  // 二级面板内部只显示末级（分类已在上一级选过）
  const text = opts.find((o) => o.value === value)?.label ?? value;

  /** 点框内任意位置开合；长按 500ms 选取值文本并写入剪贴板（拖动选取不触发开合） */
  const valueTextRef = useRef<HTMLSpanElement>(null);
  const pressRef = useRef<{ timer: number; longPressed: boolean; x: number; y: number } | null>(null);

  const startPress = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || e.button !== 0) return;
    pressRef.current = { timer: 0, longPressed: false, x: e.clientX, y: e.clientY };
    pressRef.current.timer = window.setTimeout(() => {
      const p = pressRef.current;
      if (!p || !text) return;
      p.longPressed = true;
      // 全选框内的值文本，松手即可 Ctrl+C
      const span = valueTextRef.current;
      if (span) {
        const range = document.createRange();
        range.selectNodeContents(span);
        const sel = window.getSelection();
        sel?.removeAllRanges();
        sel?.addRange(range);
      }
      navigator.clipboard?.writeText(text).catch(() => {
        document.execCommand("copy");
      });
    }, 500);
  };

  const movePress = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current;
    if (!p || p.longPressed) return;
    // 拖动选取文字：取消开合判定
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) > 6) {
      clearTimeout(p.timer);
      pressRef.current = null;
    }
  };

  const endPress = (e: ReactPointerEvent<HTMLDivElement>) => {
    const p = pressRef.current;
    pressRef.current = null;
    if (!p) return;
    clearTimeout(p.timer);
    if (!p.longPressed && Math.hypot(e.clientX - p.x, e.clientY - p.y) <= 6) {
      setOpen((o) => !o);
    }
  };

  return (
    <div ref={ref} className="relative min-w-0 flex-1">
      <div
        className={cn(
          "flex h-9 w-full items-center justify-between gap-1 rounded-md border bg-white px-2 text-[13px]",
          invalid && !disabled ? "border-red-400" : "border-border-subtle",
          disabled
            ? "cursor-not-allowed bg-neutral-50 text-neutral-400"
            : "cursor-pointer text-content-default",
        )}
        // 闭合框截断时悬停看全文（键控选项显示的是 label 而非裸 id）；完整可见的短值全程无悬浮框
        onPointerEnter={(e) => hoverClipTitle(e, text, valueTextRef.current)}
        onPointerDown={startPress}
        onPointerMove={movePress}
        onPointerUp={endPress}
        // 外层若是 <label>（如筛选器的「标签+下拉」），点框内非交互文字时浏览器会把激活
        // 转发给 label 里第一个可交互后代（右侧箭头按钮），转发来的 click 与 pointerup 的
        // 开合相抵（一开一关等于没开）——在冒泡处取消这次转发的默认行为
        onClick={(e) => e.preventDefault()}
      >
        <span
          ref={valueTextRef}
          className={cn("min-w-0 truncate select-text", !text && "text-neutral-400")}
        >
          {text || placeholder}
        </span>
        <button
          type="button"
          disabled={disabled}
          onPointerDown={(e) => e.stopPropagation()}
          onPointerUp={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setOpen((o) => !o);
          }}
          className="flex size-5 shrink-0 cursor-pointer items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-700"
          tabIndex={-1}
        >
          <ChevronDown size={13} className={open ? "rotate-180 transition-transform" : "transition-transform"} />
        </button>
      </div>

      {open && cascade ? (
        <div
          className={cn(
            "absolute top-full z-50 mt-1 flex items-start",
            casc.anchor === "right" ? "right-0" : "left-0",
          )}
        >
          <div
            ref={primaryRef}
            style={casc.primaryMax !== null ? { maxWidth: casc.primaryMax } : undefined}
            className="max-h-60 w-max min-w-[168px] overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white py-1 shadow-lg"
          >
            {sections!.map((sec) => (
              <button
                key={sec.label}
                type="button"
                onPointerEnter={(e) => hoverClipTitle(e, sec.label, e.currentTarget.firstElementChild)}
                onClick={() => setActive((a) => (a === sec.label ? null : sec.label))}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-4 px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-neutral-100",
                  active === sec.label ? "bg-neutral-50 font-medium text-content-emphasis" : "text-content-default",
                )}
              >
                <span className="min-w-0 flex-1 truncate">{sec.label}</span>
                <ChevronRight
                  size={12}
                  className={cn(
                    "shrink-0 text-neutral-400 transition-transform",
                    active === sec.label && "translate-x-0.5 text-neutral-600",
                  )}
                />
              </button>
            ))}
          </div>
          {active ? (
            <div
              ref={subRef}
              style={casc.subMax !== null ? { maxWidth: casc.subMax } : undefined}
              className={cn(
                "max-h-60 w-64 overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white py-1 shadow-lg",
                casc.subLeft ? "absolute right-full top-0 mr-1" : "ml-1",
              )}
            >
              {(sections!.find((s) => s.label === active)?.options ?? []).map((o) => (
                <button
                  key={o}
                  type="button"
                  onPointerEnter={(e) => hoverClipTitle(e, o)}
                  data-selected={o === value}
                  onClick={() => {
                    onChange(o);
                    setOpen(false);
                  }}
                  className={cn(
                    "block w-full cursor-pointer truncate px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-neutral-100",
                    o === value ? "bg-blue-50 text-blue-700" : "text-content-default",
                  )}
                >
                  {leafOf(o)}
                </button>
              ))}
            </div>
          ) : null}
        </div>
      ) : open ? (
        <div
          ref={panelRef}
          data-options-panel
          style={fit.maxW !== null ? { maxWidth: fit.maxW } : undefined}
          className={cn(
            // 内容比触发框宽时面板随之加宽（上限 440px）；越界方向与收窄按裁剪祖先量
            // （见 fit 的 layout effect），min-w-full 保证短选项时面板仍占满触发框
            "absolute top-full z-50 mt-1 max-h-60 w-max min-w-full max-w-[440px] overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white shadow-lg",
            fit.flip ? "right-0" : "left-0",
            // 可搜索面板不留顶部内边距：sticky 元素被限制在容器内容区内，
            // 若有 padding-top，滚动时选项会从边框与搜索框之间的缝隙里露出来
            searchable ? "pb-1" : "py-1",
          )}
        >
          {searchable ? (
            <div data-sticky className="sticky top-0 z-10 border-b border-border-subtle bg-white px-1.5 pb-1 pt-1">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={allowCustom ? "搜索…（可自定义）" : "搜索…"}
                className="h-7 w-full rounded bg-neutral-50 px-2 text-[12px] outline-none focus:bg-neutral-100"
              />
            </div>
          ) : null}
          {opts
            .filter((o) => !query || o.label.toLowerCase().includes(query.toLowerCase()))
            .map((o) => (
              <button
                key={o.value}
                type="button"
                onPointerEnter={(e) => hoverClipTitle(e, o.label)}
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                data-selected={o.value === value}
                className={cn(
                  "block w-full cursor-pointer truncate px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-neutral-100",
                  o.value === value ? "bg-blue-50 text-blue-700" : o.value === "" ? "text-neutral-400" : "text-content-default",
                )}
              >
                {o.label === "" ? labelOf("") : o.label}
              </button>
            ))}
          {allowCustom && query.trim() && !opts.some((o) => o.value === query.trim()) ? (
            <button
              type="button"
              onClick={() => {
                onChange(query.trim());
                setOpen(false);
              }}
              className="block w-full cursor-pointer truncate px-2.5 py-1.5 text-left text-[13px] text-blue-600 transition-colors hover:bg-neutral-100"
            >
              自定义「{query.trim()}」
            </button>
          ) : null}
          {searchable &&
          !allowCustom &&
          !opts.some((o) => !query || o.label.toLowerCase().includes(query.toLowerCase())) ? (
            <p className="px-2.5 py-1.5 text-[12px] text-neutral-400">没有匹配的选项</p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
