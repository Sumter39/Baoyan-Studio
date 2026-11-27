"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { readSessionMemory, useScrollMemory, writeSessionMemory } from "@/hooks/use-scroll-memory";
import { PdfFind, type PdfFindBus } from "./find";
import { ZoomBar, clampZoom, useCtrlWheelZoom, ZOOM_STEP } from "./zoom-bar";
import "pdfjs-dist/web/pdf_viewer.css";
import "./preview.css";

/** 与 DOCX 的 A4 页宽对齐：文档预览统一按这一列宽居中，容器更窄时才缩 */
const PAGE_MAX_WIDTH = 794;
const PAGE_GUTTER = 24;

/** PDF 原始文件直接预览：连续滚动、适宽、文字层可选可搜，不做批注/版面块等增强 */
export function PdfView({ src, className, active = true, memoryKey }: { src: string; className?: string; active?: boolean; memoryKey?: string }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [findBus, setFindBus] = useState<PdfFindBus | null>(null);
  const [zoom, setZoom] = useState(1);
  const [zoomHydrated, setZoomHydrated] = useState(false);
  const hostRef = useScrollMemory(memoryKey ? `${memoryKey}:scroll` : null, active, state === "ok");
  // pagesinit 闭包里拿不到最新 zoom，走 ref；zoom 变化时经 applyRef 重算页宽
  const zoomRef = useRef(1);
  const applyRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    let alive = true;
    let viewer: { setDocument: (doc: null) => void } | null = null;
    let loadingTask: import("pdfjs-dist").PDFDocumentLoadingTask | null = null;
    let resizeObserver: ResizeObserver | null = null;
    let initialScrollFixed = false;

    (async () => {
      const host = hostRef.current;
      if (!host) return;
      host.replaceChildren();
      try {
        const pdfjs = await import("pdfjs-dist");
        const { EventBus, PDFFindController, PDFLinkService, PDFViewer } = await import(
          "pdfjs-dist/web/pdf_viewer.mjs"
        );
        pdfjs.GlobalWorkerOptions.workerSrc = "/preview/pdf.worker.mjs";
        if (!alive) return;

        const bus = new EventBus();
        const links = new PDFLinkService({ eventBus: bus, externalLinkTarget: 2 });
        const find = new PDFFindController({ eventBus: bus, linkService: links });
        const pages = document.createElement("div");
        pages.className = "pdfViewer";
        host.append(pages);

        const pv = new PDFViewer({
          container: host,
          viewer: pages,
          eventBus: bus,
          linkService: links,
          findController: find,
          textLayerMode: 1,
          annotationMode: pdfjs.AnnotationMode.ENABLE,
          removePageBorders: true,
          maxCanvasPixels: 4 * 1024 * 1024,
          maxCanvasDim: 4096,
          imagesRightClickMinSize: -1,
        });
        viewer = pv as unknown as { setDocument: (doc: null) => void };
        links.setViewer(pv);
        bus.on("pagesinit", () => {
          // 默认 page-width 会铺满整块画布；这里改成固定页宽，两侧留出和 DOCX 一样的灰边
          const applyPageWidth = () => {
            // 课件标签页是保活的：切走后 host 变 display:none，pdf.js 内部 scrollIntoView
            // 会在 offsetParent 为 null 时抛错；隐藏时跳过，切回时 ResizeObserver 会重算
            if (!host.isConnected || host.offsetParent === null) return;
            const pageView = pv.getPageView(0);
            const naturalWidth = pageView?.viewport.width / pv.currentScale;
            if (!naturalWidth || !Number.isFinite(naturalWidth)) return;
            const atTop = host.scrollTop <= PAGE_GUTTER;
            const available = Math.max(320, host.clientWidth - PAGE_GUTTER * 2);
            pv.currentScale = (Math.min(PAGE_MAX_WIDTH, available) / naturalWidth) * zoomRef.current;
            // 重新定宽时 pdf.js 会把页顶往容器顶吸，顶部留白会被吃掉；只在原本就在顶部时补回
            if (atTop) requestAnimationFrame(() => { host.scrollTop = 0; });
          };
          applyRef.current = applyPageWidth;
          applyPageWidth();
          resizeObserver = new ResizeObserver(applyPageWidth);
          resizeObserver.observe(host);
        });
        bus.on("pagerendered", () => {
          if (alive) setState("ok");
          // PDF.js 首次渲染会把页顶对齐到容器顶，吃掉 24px 上留白；这里补回一次
          if (!initialScrollFixed) {
            initialScrollFixed = true;
            host.scrollTop = 0;
          }
        });
        bus.on("pagechanging", (event: { pageNumber: number }) => {
          if (alive) setPage(event.pageNumber);
        });

        loadingTask = pdfjs.getDocument({
          url: src,
          cMapUrl: "/pdfjs/cmaps/",
          cMapPacked: true,
          standardFontDataUrl: "/pdfjs/standard_fonts/",
          wasmUrl: "/pdfjs/wasm/",
        });
        const doc = await loadingTask.promise;
        if (!alive) {
          void loadingTask.destroy();
          return;
        }
        setTotal(doc.numPages);
        pv.setDocument(doc);
        links.setDocument(doc);
        if (alive) setFindBus(bus as unknown as PdfFindBus);
      } catch (error) {
        // 卸载触发的加载中止（StrictMode 双挂载 / 关标签）是正常路径，不当报错刷控制台
        if (alive) {
          console.error("[pdf-view]", error);
          setState("error");
        }
      }
    })();

    return () => {
      alive = false;
      resizeObserver?.disconnect();
      try {
        viewer?.setDocument(null);
      } catch {
        // viewer 可能在文档加载完成前就被卸载
      }
      void loadingTask?.destroy();
    };
  }, [src, hostRef]);

  useEffect(() => {
    if (!memoryKey) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setZoomHydrated(true);
      return;
    }
    const memory = readSessionMemory<{ zoom?: number }>(`${memoryKey}:zoom`);
    if (memory?.zoom != null && Number.isFinite(memory.zoom)) setZoom(clampZoom(memory.zoom));
    setZoomHydrated(true);
  }, [memoryKey]);

  useEffect(() => {
    if (memoryKey && zoomHydrated) writeSessionMemory(`${memoryKey}:zoom`, { zoom });
  }, [memoryKey, zoom, zoomHydrated]);

  // zoom 变化时宿主盒尺寸未必变（RO 不触发），显式重算一次页宽
  useEffect(() => {
    zoomRef.current = zoom;
    applyRef.current?.();
  }, [zoom, hostRef]);
  const stepZoom = useCallback(
    (dir: 1 | -1) => setZoom((current) => clampZoom(current + dir * ZOOM_STEP)),
    [],
  );
  useCtrlWheelZoom(hostRef, state === "ok", stepZoom);

  return (
    <div ref={rootRef} className={cn("flex h-full flex-col bg-neutral-100", className)}>
      <div className="relative min-h-0 flex-1">
        <div ref={hostRef} className="preview-pdf absolute inset-0 overflow-auto scroll-inset-b" />
        <PdfFind bus={findBus} containerRef={rootRef} />
        {state === "loading" ? (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center gap-2 text-[13px] text-neutral-500">
            <Loader2 size={14} className="animate-spin" />
            正在打开 PDF…
          </div>
        ) : null}
        {state === "error" ? (
          <div className="absolute inset-0 flex items-center justify-center text-[13px] text-neutral-500">
            PDF 解析失败，请下载查看
          </div>
        ) : null}
      </div>
      <ZoomBar zoom={zoom} onChange={setZoom}>
        {total > 0 ? (
          <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">
            {page} / {total} 页
          </span>
        ) : null}
      </ZoomBar>
    </div>
  );
}