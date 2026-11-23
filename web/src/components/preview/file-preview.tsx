"use client";

import { useState } from "react";
import { Download, FileText, Image as ImageIcon, X } from "lucide-react";
import { DocxPreview } from "@/components/preview/docx-preview";
import { DocPreview } from "@/components/preview/doc-preview";
import { PdfView } from "@/components/preview/pdf-view";
import { PptxView } from "@/components/preview/pptx-view";
import { PptView } from "@/components/preview/ppt-view";
import { SheetView } from "@/components/preview/sheet-view";
import { TextView } from "@/components/preview/text-view";
import { ZoomBar } from "@/components/preview/zoom-bar";

export type Preview =
  | { kind: "pdf"; id: number; name: string; via?: string; src?: string }
  | { kind: "docx"; id: number; name: string; src?: string }
  | { kind: "doc"; id: number; name: string; src?: string }
  | { kind: "pptx"; id: number; name: string; src?: string }
  | { kind: "ppt"; id: number; name: string; src?: string }
  | { kind: "sheet"; id: number; name: string; ext: string; src?: string }
  | { kind: "text"; id: number; name: string; ext: string; src?: string }
  | { kind: "unsupported"; id: number; name: string; ext: string; src?: string }
  | { kind: "image"; name: string; src: string }
  | { kind: "gallery"; name: string; images: { id: number; name: string }[] };

/** 文件接口 URL：预览与下载共用 */
export const fileUrl = (id: number, dl = false) =>
  `/api/files/file?id=${id}${dl ? "&dl=1" : ""}`;

/** 扩展名 → 预览对象（图片/文档分派；src 缺省走材料库接口，课件等传 override）。
 *  会话附件栏 chip、composer 卡等没有现成 Preview 的入口共用 */
export function previewForFile(name: string, ext: string, id: number, src?: string): Preview {
  const e = ext.toLowerCase();
  if (["png", "jpg", "jpeg", "webp", "gif", "bmp"].includes(e)) {
    return { kind: "image", name, src: src ?? fileUrl(id) };
  }
  const base = { id, name, ...(src ? { src } : {}) };
  switch (e) {
    case "pdf":
      return { kind: "pdf", ...base };
    case "docx":
      return { kind: "docx", ...base };
    case "doc":
      return { kind: "doc", ...base };
    case "pptx":
      return { kind: "pptx", ...base };
    case "ppt":
      return { kind: "ppt", ...base };
    case "xls":
    case "xlsx":
    case "csv":
      return { kind: "sheet", ...base, ext: e };
    case "txt":
    case "md":
    case "markdown":
      return { kind: "text", ...base, ext: e };
    default:
      return { kind: "unsupported", ...base, ext: e };
  }
}

/** gallery 逐页图片列：整列共享一个缩放；状态挂在本组件，弹窗关闭随分支卸载、下次打开回到 100% */
function GalleryImages({ images }: { images: { id: number; name: string }[] }) {
  const [imgZoom, setImgZoom] = useState(1);
  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col items-center gap-4 overflow-y-auto scroll-inset-b p-6">
        {images.map((img) => (
          <div key={img.id} className="w-[794px]" style={{ zoom: imgZoom }}>
            <div className="flex items-center justify-between px-1 pb-1.5">
              <span className="text-[11.5px] text-neutral-500">{img.name}</span>
              <a
                href={fileUrl(img.id, true)}
                download={img.name}
                className="flex items-center gap-1 text-[11.5px] text-blue-600 transition-colors hover:text-blue-800"
              >
                <Download size={11} />
                下载
              </a>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- 预览内容图，不走 next/image */}
            <img
              src={fileUrl(img.id)}
              alt={img.name}
              className="w-full rounded-lg bg-white object-contain shadow-[0_1px_2px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)]"
            />
          </div>
        ))}
      </div>
      <ZoomBar zoom={imgZoom} onChange={setImgZoom}>
        <span className="shrink-0 text-[11px] text-neutral-400">逐页图片</span>
      </ZoomBar>
    </>
  );
}

/** 文件预览弹窗（受控）：pdf/iframe、docx/doc 解析、单图、逐页图片长列；preview 为 null 时不渲染 */
export function FilePreview({
  preview,
  onClose,
}: {
  preview: Preview | null;
  onClose: () => void;
}) {
  if (!preview) return null;

  // 内容 URL：调用方可带 src 指向别的文件后端（课件 /api/learn/files/N），缺省走材料库接口
  const src =
    "src" in preview && preview.src
      ? preview.src
      : "id" in preview
        ? fileUrl(preview.id)
        : "";
  // 下载只对落在文件库里的条目有意义（材料库带 dl 参数给原始文件名；单图/贴图不提供）
  const downloadHref = "id" in preview ? `${src}${src.includes("?") ? "&" : "?"}dl=1` : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6 lg:p-10"
      onClick={onClose}
      style={{ animation: "fade-in 150ms ease-out" }}
    >
      <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
      <div
        className="relative flex h-full max-h-[86vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        style={{ animation: "modal-in 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
      >
        {/* 头部 */}
        <div className="flex h-12 shrink-0 items-center gap-2.5 border-b border-border-subtle px-4">
          {preview.kind === "image" ? (
            <ImageIcon size={15} className="shrink-0 text-neutral-500" />
          ) : (
            <FileText size={15} className="shrink-0 text-neutral-500" />
          )}
          <div className="flex min-w-0 flex-1 cursor-default items-center self-stretch">
            <span className="min-w-0 truncate text-[13.5px] font-medium text-content-emphasis">
              {preview.name}
              {"via" in preview && preview.via ? (
                <span className="ml-2 text-[11px] font-normal text-neutral-400">
                  {preview.via}
                </span>
              ) : null}
            </span>
          </div>
          {downloadHref ? (
            <a
              href={downloadHref}
              download
              title="下载"
              className="flex size-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <Download size={14} />
            </a>
          ) : null}
          <button
            onClick={onClose}
            title="关闭"
            className="flex size-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
          >
            <X size={15} />
          </button>
        </div>
        {/* 内容 */}
        <div className="flex min-h-0 flex-1 flex-col bg-neutral-100">
          {preview.kind === "docx" ? (
            <DocxPreview src={src} />
          ) : preview.kind === "doc" ? (
            <DocPreview src={src} />
          ) : preview.kind === "pdf" ? (
            <PdfView key={preview.id} src={src} />
          ) : preview.kind === "pptx" ? (
            <PptxView key={preview.id} src={src} />
          ) : preview.kind === "ppt" ? (
            <PptView key={preview.id} src={src} />
          ) : preview.kind === "sheet" ? (
            <SheetView key={preview.id} src={src} ext={preview.ext} />
          ) : preview.kind === "text" ? (
            <TextView
              key={preview.id}
              src={src}
              markdown={preview.ext === "md" || preview.ext === "markdown"}
            />
          ) : preview.kind === "unsupported" ? (
            <div className="flex h-full flex-col items-center justify-center gap-5 p-8 text-center">
              <span className="flex size-20 items-center justify-center rounded-[22px] bg-neutral-200/70 text-neutral-400">
                <FileText size={32} strokeWidth={1.5} />
              </span>
              <div className="space-y-1.5">
                <p className="text-[15px] font-medium text-neutral-700">
                  .{preview.ext} 暂不支持在线预览
                </p>
                <p className="text-[12.5px] text-neutral-400">下载后可用本地应用打开</p>
              </div>
              <a
                href={downloadHref ?? src}
                download
                className="inline-flex items-center gap-1.5 rounded-lg border border-border-subtle bg-white px-4 py-2 text-[13px] font-medium text-neutral-700 shadow-sm transition-colors hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900"
              >
                <Download size={14} />
                下载
              </a>
            </div>
          ) : preview.kind === "image" ? (
            <div className="flex min-h-0 flex-1 items-center justify-center overflow-hidden p-6">
              {/* eslint-disable-next-line @next/next/no-img-element -- 预览内容图，不走 next/image */}
              <img
                src={preview.src}
                alt={preview.name}
                className="max-h-full max-w-full rounded-lg bg-white object-contain shadow-[0_1px_2px_rgba(0,0,0,0.08),0_8px_24px_rgba(0,0,0,0.06)]"
              />
            </div>
          ) : (
            <GalleryImages images={preview.images} />
          )}
        </div>
      </div>
    </div>
  );
}
