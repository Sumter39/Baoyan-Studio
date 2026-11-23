"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { DomFind } from "./find";
import { ZoomBar, clampZoom, useCtrlWheelZoom, ZOOM_STEP } from "./zoom-bar";
import "./preview.css";

/**
 * .doc 在线预览：@file-viewer/doc 在浏览器里直接解析 Word 97-2003 二进制（CFB → FIB → 文本/属性），
 * 渲染成 HTML + CSS。与 .docx 一样是前端展示，不经过服务端转换。
 */
export function DocPreview({ src, className }: { src: string; className?: string }) {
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
    <div className={`flex h-full flex-col ${className ?? ""}`}>
      <div ref={scrollRef} className="preview-doc min-h-0 flex-1 overflow-auto scroll-inset-b bg-neutral-100 p-6">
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
        <div
          ref={ref}
          style={{ zoom }}
          className={state === "ok" ? "mx-auto w-fit" : "hidden"}
        />
      </div>
      <DomFind targetRef={scrollRef} />
      <ZoomBar zoom={zoom} onChange={setZoom} />
    </div>
  );
}
