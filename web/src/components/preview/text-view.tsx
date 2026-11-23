"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { MarkdownView } from "@/features/courses/md-view";
import { DomFind } from "./find";

function decodeText(buffer: ArrayBuffer) {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    try {
      return new TextDecoder("gb18030").decode(buffer);
    } catch {
      return new TextDecoder("utf-8").decode(buffer);
    }
  }
}

/** TXT / Markdown 直接预览：文本原样显示，MD 复用课程资料的 Markdown 渲染 */
export function TextView({
  src,
  markdown = false,
  className,
}: {
  src: string;
  markdown?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [content, setContent] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const text = decodeText(await res.arrayBuffer());
        if (!alive) return;
        setContent(text);
        setState("ok");
      } catch (error) {
        console.error("[text-view]", error);
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [src]);

  return (
    <div className={cn("relative h-full", className)}>
      <div ref={scrollRef} className="h-full overflow-auto scroll-inset-b bg-white">
        {state === "loading" ? (
          <div className="flex h-full items-center justify-center gap-2 text-[13px] text-neutral-500">
            <Loader2 size={14} className="animate-spin" />
            正在读取文件…
          </div>
        ) : state === "error" ? (
          <div className="flex h-full items-center justify-center text-[13px] text-neutral-500">
            文件读取失败，请下载查看
          </div>
        ) : markdown ? (
          <div className="mx-auto max-w-3xl px-8 py-6">
            <MarkdownView content={content} />
          </div>
        ) : (
          <pre className="mx-auto max-w-4xl whitespace-pre-wrap break-words px-8 py-6 text-[13px] leading-6 text-neutral-800">
            {content}
          </pre>
        )}
      </div>
      <DomFind targetRef={scrollRef} />
    </div>
  );
}