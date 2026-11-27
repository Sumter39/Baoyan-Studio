"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useState } from "react";
import { Download, FileText, X } from "lucide-react";
import { DocxPreview } from "@/components/preview/docx-preview";
import { DocPreview } from "@/components/preview/doc-preview";
import { PdfView } from "@/components/preview/pdf-view";
import { PptxView } from "@/components/preview/pptx-view";
import { PptView } from "@/components/preview/ppt-view";
import { SheetView } from "@/components/preview/sheet-view";
import { TextView } from "@/components/preview/text-view";
import { ZoomBar } from "@/components/preview/zoom-bar";
import { previewKind } from "@/lib/files/preview-kind";

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

/** 可复用的文件预览弹窗：url 生成器由调用方传入（材料库 / 院校 / 邮件附件共用） */
export function FilePreview({
  file,
  url,
  onClose,
}: {
  file: { name: string; ext: string; size: number };
  url: (download?: boolean) => string;
  onClose: () => void;
}) {
  const ext = file.ext.toLowerCase();
  const kind = previewKind(ext);
  // 图片走弹窗自己的缩放；文档类缩放在各查看器内部
  const [imgZoom, setImgZoom] = useState(1);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 sm:p-8" onClick={onClose}>
      <div
        className="flex h-full max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 border-b border-border-subtle px-3 py-2">
          <FileText size={13} className="shrink-0 text-neutral-400" />
          <span className="min-w-0 flex-1 truncate text-[12px] text-neutral-700">{file.name}</span>
          <span className="shrink-0 text-[11px] tabular-nums text-neutral-400">{kb(file.size)}</span>
          <a
            href={url(true)}
            className="flex shrink-0 items-center gap-1 rounded px-1.5 py-1 text-[11px] text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            <Download size={11} /> 下载
          </a>
          <Tip label="关闭">
            <button
              onClick={onClose}
              className="flex size-6 shrink-0 items-center justify-center rounded text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={14} />
            </button>
          </Tip>
        </div>

        <div className="min-h-0 flex-1 overflow-auto scroll-inset-b bg-neutral-100">
          {kind === "image" ? (
            <div className="p-6">
              <div className="mx-auto w-[794px]" style={{ zoom: imgZoom }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={url()}
                  alt={file.name}
                  className="w-full rounded-lg bg-white object-contain shadow-[0_1px_2px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)]"
                />
              </div>
            </div>
          ) : kind === "pdf" ? (
            <PdfView key={file.name} src={url()} />
          ) : kind === "docx" ? (
            <DocxPreview key={file.name} src={url()} />
          ) : kind === "doc" ? (
            <DocPreview key={file.name} src={url()} />
          ) : kind === "pptx" ? (
            <PptxView key={file.name} src={url()} />
          ) : kind === "ppt" ? (
            <PptView key={file.name} src={url()} />
          ) : kind === "sheet" ? (
            <SheetView key={file.name} src={url()} ext={ext} />
          ) : kind === "text" ? (
            <TextView key={file.name} src={url()} markdown={ext === "md" || ext === "markdown"} />
          ) : (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-8 text-center">
              <FileText size={22} className="text-neutral-300" />
              <p className="text-[12px] text-neutral-500">{ext ? `.${ext} 不能在线预览` : "该格式不能在线预览"}</p>
              <a
                href={url(true)}
                className="rounded-lg border border-border-subtle bg-white px-2.5 py-1 text-[11px] text-neutral-600 hover:border-neutral-300 hover:text-neutral-900"
              >
                下载后查看
              </a>
            </div>
          )}
        </div>
        {kind === "image" ? <ZoomBar zoom={imgZoom} onChange={setImgZoom} /> : null}
      </div>
    </div>
  );
}
