"use client";

import { Tip } from "@/components/ui/tooltip";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { ChevronDown, ChevronUp, X } from "lucide-react";

const MAX_MATCHES = 2000;
const HIGHLIGHT_ALL = "preview-find-all";
const HIGHLIGHT_CURRENT = "preview-find-current";
const BAR_ATTR = "data-preview-find";

type HighlightRegistry = { set: (name: string, value: unknown) => void; delete: (name: string) => void };
type HighlightCtor = new (...ranges: Range[]) => unknown;

/** CSS Custom Highlight API：不改动文档结构，避免为了高亮把渲染内容拆碎 */
function highlightRegistry() {
  if (typeof CSS === "undefined") return null;
  return (CSS as unknown as { highlights?: HighlightRegistry }).highlights ?? null;
}

function paintMatches(ranges: Range[], index: number) {
  const registry = highlightRegistry();
  const Ctor = (window as unknown as { Highlight?: HighlightCtor }).Highlight;
  if (!registry || !Ctor) return;
  if (ranges.length) registry.set(HIGHLIGHT_ALL, new Ctor(...ranges));
  else registry.delete(HIGHLIGHT_ALL);
  const current = ranges[index];
  if (current) registry.set(HIGHLIGHT_CURRENT, new Ctor(current));
  else registry.delete(HIGHLIGHT_CURRENT);
}

function clearMatches() {
  const registry = highlightRegistry();
  registry?.delete(HIGHLIGHT_ALL);
  registry?.delete(HIGHLIGHT_CURRENT);
}

/** 课程工作台会把所有标签页都挂载、用 hidden 隐藏；只有可见的预览才响应 Ctrl+F */
function isVisible(node: HTMLElement | null) {
  if (!node) return false;
  return node.checkVisibility();
}

function collectRanges(root: HTMLElement, needle: string) {
  const keyword = needle.toLocaleLowerCase();
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!node.nodeValue || !parent) return NodeFilter.FILTER_REJECT;
      if (parent.closest(`script, style, textarea, input, [${BAR_ATTR}]`)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });
  let node = walker.nextNode();
  while (node) {
    const text = node.nodeValue ?? "";
    const haystack = text.toLocaleLowerCase();
    let from = 0;
    while (ranges.length < MAX_MATCHES) {
      const at = haystack.indexOf(keyword, from);
      if (at === -1) break;
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + needle.length);
      ranges.push(range);
      from = at + Math.max(needle.length, 1);
    }
    if (ranges.length >= MAX_MATCHES) break;
    node = walker.nextNode();
  }
  return ranges;
}

function revealRange(container: HTMLElement, range: Range) {
  const rect = range.getBoundingClientRect();
  const box = container.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  if (rect.top < box.top + 48 || rect.bottom > box.bottom - 24) {
    container.scrollTop += rect.top - box.top - Math.max(24, box.height / 3);
  }
  if (rect.left < box.left || rect.right > box.right - 16) {
    container.scrollLeft += rect.left - box.left - Math.max(16, box.width / 3);
  }
}

function FindBar({
  inputRef,
  query,
  count,
  current,
  onQueryChange,
  onNext,
  onPrev,
  onClose,
}: {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  count: number;
  current: number;
  onQueryChange: (value: string) => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
}) {
  useEffect(() => {
    inputRef.current?.focus();
  }, [inputRef]);

  return (
    <div
      {...{ [BAR_ATTR]: "" }}
      className="absolute right-3 top-3 z-40 flex h-10 w-[340px] items-center rounded-lg bg-white pr-1 shadow-[0_2px_6px_rgba(0,0,0,0.16),0_8px_24px_rgba(0,0,0,0.08)]"
    >
      <input
        ref={inputRef}
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            // 预览弹窗自己监听 Esc 关闭；查找条先吃掉，避免连同预览一起关掉
            event.stopPropagation();
            onClose();
          } else if (event.key === "Enter") {
            event.preventDefault();
            if (event.shiftKey) onPrev();
            else onNext();
          }
        }}
        placeholder="在预览中查找"
        aria-label="在预览中查找"
        className="h-full min-w-0 flex-1 bg-transparent pl-3 pr-1 text-[13px] font-medium text-[#202124] outline-none placeholder:font-normal placeholder:text-[#9aa0a6]"
      />
      <span
        onMouseDown={(event) => {
          // Chrome 的计数区点击也会把焦点送回输入框
          event.preventDefault();
          inputRef.current?.focus();
        }}
        className="w-14 shrink-0 cursor-text select-none pr-1 text-right text-[12px] tabular-nums text-[#5f6368]"
      >
        {query ? (count ? `${current + 1}/${count}` : "0/0") : ""}
      </span>
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-neutral-200" />
      <Tip label="上一个">
        <button
          type="button"
          aria-label="上一个"
          disabled={!count}
          onClick={onPrev}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#5f6368] transition-colors hover:bg-[#f1f3f4] hover:text-[#202124] disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronUp size={16} strokeWidth={2} />
        </button>
      </Tip>
      <Tip label="下一个">
        <button
          type="button"
          aria-label="下一个"
          disabled={!count}
          onClick={onNext}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#5f6368] transition-colors hover:bg-[#f1f3f4] hover:text-[#202124] disabled:pointer-events-none disabled:opacity-40"
        >
          <ChevronDown size={16} strokeWidth={2} />
        </button>
      </Tip>
      <Tip label="关闭">
        <button
          type="button"
          aria-label="关闭查找"
          onClick={onClose}
          className="flex size-8 shrink-0 items-center justify-center rounded-full text-[#5f6368] transition-colors hover:bg-[#f1f3f4] hover:text-[#202124]"
        >
          <X size={16} strokeWidth={2} />
        </button>
      </Tip>
    </div>
  );
}

/** HTML 类预览（DOCX / DOC / TXT / MD / 表格 / PPTX）在渲染结果里查找 */
export function DomFind({ targetRef }: { targetRef: RefObject<HTMLElement | null> }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const queryRef = useRef("");
  const matchesRef = useRef<Range[]>([]);
  const currentRef = useRef(0);

  const apply = useCallback(
    (ranges: Range[], index: number, reveal: boolean) => {
      const safe = ranges.length ? Math.min(Math.max(index, 0), ranges.length - 1) : 0;
      matchesRef.current = ranges;
      currentRef.current = safe;
      setCount(ranges.length);
      setCurrent(safe);
      paintMatches(ranges, safe);
      const target = targetRef.current;
      if (reveal && target && ranges[safe]) revealRange(target, ranges[safe]);
    },
    [targetRef],
  );

  const runSearch = useCallback(
    (value: string, options: { reveal?: boolean; keepIndex?: boolean } = {}) => {
      const target = targetRef.current;
      if (!target || !value) {
        apply([], 0, false);
        return;
      }
      apply(collectRanges(target, value), options.keepIndex ? currentRef.current : 0, options.reveal !== false);
    },
    [apply, targetRef],
  );

  const openBar = useCallback(() => {
    setOpen(true);
    if (!queryRef.current) {
      const target = targetRef.current;
      const selection = window.getSelection();
      if (target && selection && !selection.isCollapsed && target.contains(selection.anchorNode)) {
        const selected = selection.toString().trim().slice(0, 100);
        if (selected) {
          queryRef.current = selected;
          setQuery(selected);
          runSearch(selected);
        }
      }
    }
    window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 0);
  }, [runSearch, targetRef]);

  const closeBar = useCallback(() => {
    setOpen(false);
    setQuery("");
    queryRef.current = "";
    apply([], 0, false);
    clearMatches();
  }, [apply]);

  const changeQuery = useCallback(
    (value: string) => {
      setQuery(value);
      queryRef.current = value;
      runSearch(value);
    },
    [runSearch],
  );

  const step = useCallback(
    (delta: number) => {
      const ranges = matchesRef.current;
      const total = ranges.length;
      if (!total) return;
      const next = (currentRef.current + delta + total) % total;
      currentRef.current = next;
      setCurrent(next);
      paintMatches(ranges, next);
      const target = targetRef.current;
      if (target) revealRange(target, ranges[next]);
    },
    [targetRef],
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      if (!isVisible(targetRef.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      openBar();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [openBar, targetRef]);

  // PPTX 的幻灯片是窗口化渲染的，滚动后新挂载的文本也纳入当前搜索结果
  useEffect(() => {
    if (!open || !query) return;
    const target = targetRef.current;
    if (!target) return;
    let timer = 0;
    const observer = new MutationObserver(() => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (queryRef.current) runSearch(queryRef.current, { reveal: false, keepIndex: true });
      }, 250);
    });
    observer.observe(target, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      window.clearTimeout(timer);
    };
  }, [open, query, runSearch, targetRef]);

  useEffect(() => () => clearMatches(), []);

  if (!open) return null;
  return (
    <FindBar
      inputRef={inputRef}
      query={query}
      count={count}
      current={current}
      onQueryChange={changeQuery}
      onNext={() => step(1)}
      onPrev={() => step(-1)}
      onClose={closeBar}
    />
  );
}

export type PdfFindBus = {
  on: (name: string, listener: (data: FindCountEvent) => void) => void;
  off: (name: string, listener: (data: FindCountEvent) => void) => void;
  dispatch: (name: string, data?: Record<string, unknown>) => void;
};

type FindCountEvent = { matchesCount?: { current?: number; total?: number } };

/** PDF 用 PDF.js 的 findController：全文查找，不局限于已渲染页 */
export function PdfFind({
  bus,
  containerRef,
}: {
  bus: PdfFindBus | null;
  containerRef: RefObject<HTMLElement | null>;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [count, setCount] = useState(0);
  const [current, setCurrent] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  const fire = useCallback(
    (type: string, value: string, findPrevious = false) => {
      bus?.dispatch("find", {
        source: "preview-find",
        type,
        query: value,
        caseSensitive: false,
        entireWord: false,
        highlightAll: true,
        findPrevious,
        matchDiacritics: false,
      });
    },
    [bus],
  );

  const closeBar = useCallback(() => {
    setOpen(false);
    setQuery("");
    setCount(0);
    setCurrent(0);
    bus?.dispatch("findbarclose", { source: "preview-find" });
  }, [bus]);

  useEffect(() => {
    if (!bus) return;
    const applyCount = (event: FindCountEvent) => {
      const total = event.matchesCount?.total ?? 0;
      const active = event.matchesCount?.current ?? 0;
      setCount(total);
      setCurrent(active > 0 ? active - 1 : 0);
    };
    bus.on("updatefindmatchescount", applyCount);
    bus.on("updatefindcontrolstate", applyCount);
    return () => {
      bus.off("updatefindmatchescount", applyCount);
      bus.off("updatefindcontrolstate", applyCount);
      bus.dispatch("findbarclose", { source: "preview-find" });
    };
  }, [bus]);

  useEffect(() => {
    if (!bus) return;
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.key.toLowerCase() !== "f") return;
      if (!isVisible(containerRef.current)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(true);
      window.setTimeout(() => {
        inputRef.current?.focus();
        inputRef.current?.select();
      }, 0);
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [bus, containerRef]);

  if (!open) return null;
  return (
    <FindBar
      inputRef={inputRef}
      query={query}
      count={count}
      current={current}
      onQueryChange={(value) => {
        setQuery(value);
        setCount(0);
        setCurrent(0);
        if (value) fire("", value);
        else bus?.dispatch("findbarclose", { source: "preview-find" });
      }}
      onNext={() => fire("again", query)}
      onPrev={() => fire("again", query, true)}
      onClose={closeBar}
    />
  );
}
