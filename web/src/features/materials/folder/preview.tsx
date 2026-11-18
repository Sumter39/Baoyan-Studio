"use client";

import { Download, FileText, X } from "lucide-react";
import { DocxPreview } from "@/components/preview/docx-preview";
import { DocPreview } from "@/components/preview/doc-preview";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

export type Preview =
  | { kind: "pdf"; id: number; name: string; via?: string }
  | { kind: "docx"; id: number; name: string }
  | { kind: "doc"; id: number; name: string }
  | { kind: "gallery"; name: string; images: { id: number; name: string }[] };

/** 文件接口 URL：预览与下载共用 */
export const fileUrl = (id: number, dl = false) =>
  `/api/files/file?id=${id}${dl ? "&dl=1" : ""}`;

/** 文件预览弹窗（受控）：pdf/iframe、docx/doc 解析、逐页图片长列；preview 为 null 时不渲染 */
export function FolderPreview({
  preview,
  onClose,
}: {
  preview: Preview | null;
  onClose: () => void;
}) {
  if (!preview) return null;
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
          <FileText size={15} className="shrink-0 text-neutral-500" />
          <Tooltip>
            <TooltipTrigger
              render={<span className="min-w-0 flex-1 cursor-default truncate text-[13.5px] font-medium text-content-emphasis" />}
            >
              {preview.name}
              {"via" in preview && preview.via ? (
                <span className="ml-2 text-[11px] font-normal text-neutral-400">
                  {preview.via}
                </span>
              ) : null}
            </TooltipTrigger>
            <TooltipContent side="top">{preview.name}</TooltipContent>
          </Tooltip>
          {preview.kind === "pdf" || preview.kind === "doc" ? (
            <a
              href={`${fileUrl(preview.id)}&dl=1`}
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
        <div className="min-h-0 flex-1 bg-neutral-100">
          {preview.kind === "docx" ? (
            <DocxPreview src={fileUrl(preview.id)} />
          ) : preview.kind === "doc" ? (
            <DocPreview src={fileUrl(preview.id)} />
          ) : preview.kind === "pdf" ? (
            <iframe src={fileUrl(preview.id)} title={preview.name} className="size-full border-0" />
          ) : (
            <div className="flex h-full flex-col items-center gap-5 overflow-y-auto scroll-inset-b p-5">
              {preview.images.map((img) => (
                <div key={img.id} className="w-full max-w-2xl">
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
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={fileUrl(img.id)}
                    alt={img.name}
                    className="w-full rounded-lg bg-white object-contain shadow-sm"
                  />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
