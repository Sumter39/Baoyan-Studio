"use client";

import { useEffect, useRef, useState } from "react";
import { AlignCenter, AlignLeft, AlignRight, Bold, Italic, RemoveFormatting, Underline } from "lucide-react";
import { cn } from "@/lib/utils";

/** 需要亮灯显示的排版命令；justifyLeft 是默认对齐（queryCommandState 恒真），不参与亮灯 */
const FMT_STATE_CMDS = ["bold", "italic", "underline", "justifyCenter", "justifyRight"];

/**
 * 排版工具栏配套逻辑：亮灯状态跟随编辑器选区（selectionchange 驱动），
 * runCmd 执行 execCommand，无选区时先把光标落到编辑器末尾。
 * getEl 返回作用元素（contenteditable），经 ref 读取保证每次拿到最新节点。
 */
export function useFormatToolbar(getEl: () => HTMLElement | null) {
  const getElRef = useRef(getEl);
  getElRef.current = getEl;
  const [fmt, setFmt] = useState<Record<string, boolean>>({});

  const syncFmt = () => {
    const el = getElRef.current();
    const sel = window.getSelection();
    if (!el || !sel?.anchorNode || !el.contains(sel.anchorNode)) {
      setFmt((prev) => (Object.keys(prev).length ? {} : prev));
      return;
    }
    const next: Record<string, boolean> = {};
    for (const cmd of FMT_STATE_CMDS) next[cmd] = document.queryCommandState(cmd);
    setFmt((prev) => {
      for (const cmd of FMT_STATE_CMDS) if (prev[cmd] !== next[cmd]) return next;
      return prev;
    });
  };

  // 光标移动/输入/点选都会触发 selectionchange，亮灯始终跟着选区走
  useEffect(() => {
    document.addEventListener("selectionchange", syncFmt);
    return () => document.removeEventListener("selectionchange", syncFmt);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runCmd = (cmd: string) => {
    const el = getElRef.current();
    if (!el) return;
    const sel = window.getSelection();
    if (!el.contains(sel?.anchorNode ?? null)) {
      el.focus();
      const r = document.createRange();
      r.selectNodeContents(el);
      r.collapse(false);
      sel?.removeAllRanges();
      sel?.addRange(r);
    }
    document.execCommand(cmd, false);
    syncFmt();
  };

  return { fmt, runCmd };
}

/** 排版工具栏（QQ 邮箱式）：按钮 mousedown 不夺焦，保住编辑器选区 */
export function RichToolbar({
  onCmd,
  active,
  size = "sm",
  className,
}: {
  onCmd: (cmd: string) => void;
  active: Record<string, boolean>;
  /** sm=24px 钮 12px 图标；md=28px 钮 14px 图标 */
  size?: "sm" | "md";
  className?: string;
}) {
  const items = [
    { cmd: "bold", icon: Bold, title: "加粗" },
    { cmd: "italic", icon: Italic, title: "斜体" },
    { cmd: "underline", icon: Underline, title: "下划线" },
    { cmd: "justifyLeft", icon: AlignLeft, title: "左对齐" },
    { cmd: "justifyCenter", icon: AlignCenter, title: "居中" },
    { cmd: "justifyRight", icon: AlignRight, title: "右对齐" },
    { cmd: "removeFormat", icon: RemoveFormatting, title: "清除格式" },
  ];
  return (
    <div className={cn("flex items-center gap-0.5", className)}>
      {items.map(({ cmd, icon: Icon, title }) => (
        <button
          key={cmd}
          type="button"
          title={title}
          aria-pressed={!!active[cmd]}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onCmd(cmd)}
          className={cn(
            "flex items-center justify-center rounded transition-colors",
            size === "sm" ? "size-6" : "size-7",
            active[cmd]
              ? "bg-neutral-200 text-neutral-900"
              : "text-neutral-500 hover:bg-neutral-100 hover:text-neutral-800",
          )}
        >
          <Icon size={size === "sm" ? 12 : 14} />
        </button>
      ))}
    </div>
  );
}
