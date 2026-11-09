"use client";

import { useEffect, useRef, useState } from "react";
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
  /** 二级面板右侧放不下时翻到左侧 */
  const [flip, setFlip] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const subRef = useRef<HTMLDivElement>(null);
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

  // 二级面板越出视口时翻到左侧
  useEffect(() => {
    if (!active) {
      setFlip(false);
      return;
    }
    const el = subRef.current;
    if (!el) return;
    if (el.getBoundingClientRect().right > window.innerWidth - 8) setFlip(true);
  }, [active]);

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
        title={value || undefined}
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
        <div className="absolute left-0 top-full z-50 mt-1 flex items-start">
          <div className="max-h-60 w-max min-w-[168px] overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white py-1 shadow-lg">
            {sections!.map((sec) => (
              <button
                key={sec.label}
                type="button"
                onClick={() => setActive((a) => (a === sec.label ? null : sec.label))}
                className={cn(
                  "flex w-full cursor-pointer items-center justify-between gap-4 px-2.5 py-1.5 text-left text-[13px] transition-colors hover:bg-neutral-100",
                  active === sec.label ? "bg-neutral-50 font-medium text-content-emphasis" : "text-content-default",
                )}
              >
                <span className="whitespace-nowrap">{sec.label}</span>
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
              className={cn(
                "max-h-60 w-64 overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white py-1 shadow-lg",
                flip ? "absolute right-full top-0 mr-1" : "ml-1",
              )}
            >
              {(sections!.find((s) => s.label === active)?.options ?? []).map((o) => (
                <button
                  key={o}
                  type="button"
                  title={o}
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
          data-options-panel
          className={cn(
            "absolute inset-x-0 top-full z-50 mt-1 max-h-60 overflow-y-auto scroll-inset-y rounded-md border border-border-subtle bg-white shadow-lg",
            // 可搜索面板不留顶部内边距：sticky 元素被限制在容器内容区内，
            // 若有 padding-top，滚动时选项会从边框与搜索框之间的缝隙里露出来
            searchable ? "pb-1" : "py-1",
          )}
        >
          {searchable ? (
            <div data-sticky className="sticky top-0 z-10 border-b border-border-subtle bg-white px-1.5 pb-1 pt-1">
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索…"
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
                onClick={() => {
                  onChange(o.value);
                  setOpen(false);
                }}
                title={o.label || undefined}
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
