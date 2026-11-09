"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * docx 在线预览：docx-preview 按 Word 原始排版渲染。
 * src 只要能取到 .docx 原始字节即可（材料库、院校附件各走各的下载接口）。
 * .doc 走 components/doc-preview.tsx（浏览器里直接解析二进制，不经转换）。
 */
export function DocxPreview({ src, className }: { src: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const { renderAsync } = await import("docx-preview");
        if (!alive || !ref.current) return;
        ref.current.innerHTML = "";
        await renderAsync(buf, ref.current, undefined, {
          inWrapper: true,
          ignoreLastRenderedPageBreak: false,
          experimental: true,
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

  return (
    <div className={cn("h-full overflow-auto scroll-inset-b bg-neutral-200 p-6", className)}>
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
      <div ref={ref} className={cn("mx-auto w-fit min-w-[60%]", state !== "ok" && "hidden")} />
    </div>
  );
}
