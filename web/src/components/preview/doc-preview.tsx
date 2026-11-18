"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

/**
 * .doc 在线预览：@file-viewer/doc 在浏览器里直接解析 Word 97-2003 二进制（CFB → FIB → 文本/属性），
 * 渲染成 HTML + CSS。与 .docx 一样是前端展示，不经过服务端转换。
 */
export function DocPreview({ src, className }: { src: string; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await fetch(src, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = await res.arrayBuffer();
        const { createMsDocViewer } = await import("@file-viewer/doc");
        if (!alive || !ref.current) return;
        await createMsDocViewer(ref.current).load(buf);
        if (alive) setState("ok");
      } catch (e) {
        console.error("[doc-preview]", e);
        if (alive) setState("error");
      }
    })();
    return () => {
      alive = false;
    };
  }, [src]);

  return (
    <div className={`h-full overflow-auto scroll-inset-b bg-neutral-200 p-6 ${className ?? ""}`}>
      {state === "loading" ? (
        <div className="flex h-full items-center justify-center gap-2 text-[13px] text-neutral-500">
          <Loader2 size={14} className="animate-spin" />
          正在解析文档…
        </div>
      ) : state === "error" ? (
        <div className="flex h-full items-center justify-center text-[13px] text-neutral-500">
          解析失败，请下载查看
        </div>
      ) : null}
      <div ref={ref} className={state === "ok" ? "mx-auto w-fit min-w-[60%]" : "hidden"} />
    </div>
  );
}
