"use client";

import { useEffect, useRef, type CSSProperties } from "react";
import { sanitizeDocHtml } from "@/lib/doc-html";
import { cn } from "@/lib/utils";

/**
 * 受控 contenteditable 富文本（HTML 片段进、消毒后的 HTML 片段出）。
 * 外部值（生成流、载入、清空）直接重设 DOM；自身输入只在「最近上报值 ≠ 新 value」
 * 时才回写 DOM，打字造成的状态回环不会动 DOM、不丢光标。
 */
export function RichText({
  value,
  onChange,
  disabled = false,
  placeholder,
  className,
  style,
  editorRef,
  scrollRef,
}: {
  value: string;
  onChange: (html: string) => void;
  disabled?: boolean;
  placeholder?: string;
  className?: string;
  style?: CSSProperties;
  /** 拿到底层元素：工具栏 execCommand / 光标兜底用 */
  editorRef?: (el: HTMLDivElement | null) => void;
  /** 把可滚动容器交给父级（流式贴底用） */
  scrollRef?: (el: HTMLDivElement | null) => void;
}) {
  const inner = useRef<HTMLDivElement | null>(null);
  const emitted = useRef<string | null>(null);

  useEffect(() => {
    // 回车默认产出 <p>，与文书的段落口径一致
    document.execCommand("defaultParagraphSeparator", false, "p");
  }, []);

  useEffect(() => {
    editorRef?.(inner.current);
    scrollRef?.(inner.current);
    return () => {
      editorRef?.(null);
      scrollRef?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const el = inner.current;
    if (!el || value === emitted.current) return;
    el.innerHTML = value;
    emitted.current = value;
  }, [value]);

  const emit = () => {
    const el = inner.current;
    if (!el) return;
    // 只剩空壳（br / 空 p）时清掉，让占位符回归
    if (!el.textContent?.trim() && !el.querySelector("img")) el.innerHTML = "";
    const html = sanitizeDocHtml(el.innerHTML);
    emitted.current = html;
    onChange(html);
  };

  return (
    <div
      ref={inner}
      contentEditable={!disabled}
      suppressContentEditableWarning
      role="textbox"
      aria-multiline="true"
      data-placeholder={placeholder}
      onInput={emit}
      onPaste={(e) => {
        // 外部内容只收纯文本，防止带进不可控的标签与样式
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (text) {
          e.preventDefault();
          document.execCommand("insertText", false, text);
        }
      }}
      className={cn("rich-empty whitespace-pre-wrap break-words outline-none", className)}
      style={style}
    />
  );
}
