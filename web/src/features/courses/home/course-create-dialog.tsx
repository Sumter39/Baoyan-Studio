"use client";

import { useRouter } from "next/navigation";
import { FileText, Loader2, Presentation, Upload, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { COURSEWARE_ACCEPT } from "@/features/courses/workbench/tabs";

export type UploadMode = "summary" | "courseware";

const DOCUMENT_ACCEPT = ".md";
const MAX_FILE_SIZE = 100 * 1024 * 1024;

export function isCoursewareFile(file: File) {
  return /\.(pdf|pptx|pptm|ppsx|ppsm|potx|potm|docx|docm|md|markdown|mdx)$/i.test(file.name);
}

function validFiles(mode: UploadMode, list: File[]) {
  if (mode === "summary") {
    if (list.length !== 1 || !/\.md$/i.test(list[0].name)) {
      toast.error("总结文档仅支持一个 MD 文件");
      return false;
    }
    return true;
  }
  if (!list.every(isCoursewareFile)) {
    toast.error("课件仅支持 PDF / PPT / DOC / MD 类文件");
    return false;
  }
  if (list.some((file) => file.size > MAX_FILE_SIZE)) {
    toast.error("单个课件不能超过 100MB");
    return false;
  }
  return true;
}

/** 新建课程弹层：总结文档严格单 MD，课件走完整白名单；mock 供预览演示 */
export function CourseCreateDialog({
  initialMode,
  initialFiles,
  onClose,
  mock = false,
  onMockCreate,
}: {
  initialMode: UploadMode;
  initialFiles: File[];
  onClose: () => void;
  mock?: boolean;
  onMockCreate?: (name: string, mode: UploadMode, fileCount: number) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const documentRef = useRef<HTMLInputElement>(null);
  const coursewareRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<UploadMode>(initialMode);
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [busy, setBusy] = useState(false);
  const [dragging, setDragging] = useState(false);
  const busyRef = useRef(false);
  const router = useRouter();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
  }, []);

  const closeDialog = useCallback(() => {
    if (busyRef.current) return;
    dialogRef.current?.close();
  }, []);

  const upload = useCallback(async (nextMode: UploadMode, list: File[]) => {
    if (busyRef.current || !validFiles(nextMode, list)) return;
    const body = new FormData();
    for (const file of list) body.append("files", file);
    body.append("mode", nextMode);
    busyRef.current = true;
    setMode(nextMode);
    setFiles(list);
    setBusy(true);
    try {
      if (mock) {
        await new Promise((resolve) => window.setTimeout(resolve, 450));
        const name = list[0]?.name.replace(/\.[^.]+$/, "") || "未命名课程";
        onMockCreate?.(name, nextMode, list.length);
        toast.success("演示课程已创建");
        onClose();
        return;
      }
      const response = await fetch("/api/learn/courses", { method: "POST", body });
      const result = (await response.json()) as { ok: boolean; id?: number; error?: string; ignored?: { name: string; reason: string }[] };
      if (!result.ok || !result.id) {
        toast.error(result.error ?? "建课失败");
        return;
      }
      if (result.ignored?.length) {
        toast.error(result.ignored.map((file) => `${file.name}：${file.reason}`).join("；"));
      } else {
        toast.success("课程已创建");
      }
      onClose();
      router.push(`/learn/${result.id}`);
    } catch {
      toast.error("建课失败，请重试");
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [mock, onClose, onMockCreate, router]);

  useEffect(() => {
    if (!initialFiles.length) return;
    const timer = window.setTimeout(() => void upload(initialMode, initialFiles), 0);
    return () => window.clearTimeout(timer);
  }, [initialFiles, initialMode, upload]);

  function choose(nextMode: UploadMode, list: FileList | null) {
    if (!list?.length) return;
    void upload(nextMode, Array.from(list));
  }

  function drop(event: DragEvent<HTMLButtonElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const list = Array.from(event.dataTransfer.files);
    if (!list.length) return;
    void upload(mode, list);
  }

  const documentMode = mode === "summary";

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-course-title"
      onCancel={(event) => {
        if (event.target !== event.currentTarget) return;
        event.preventDefault();
        closeDialog();
      }}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeDialog();
      }}
      className="m-auto w-[calc(100vw-32px)] max-w-[520px] overflow-visible rounded-2xl border border-neutral-200 bg-white p-0 text-neutral-800 shadow-[0_24px_80px_rgba(23,23,23,0.18)] backdrop:bg-neutral-950/25 backdrop:backdrop-blur-[2px]"
    >
      <div className="flex items-center justify-between px-6 pt-6">
        <h2 id="new-course-title" className="text-[19px] font-semibold tracking-[-0.02em]">{busy ? "正在添加资料" : "添加学习资料"}</h2>
        <button type="button" aria-label="关闭添加资料" onClick={closeDialog} disabled={busy} className="flex size-9 items-center justify-center rounded-lg text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:pointer-events-none">
          <X className="size-4" />
        </button>
      </div>

      {busy ? (
        <div className="flex min-h-[260px] flex-col items-center justify-center px-6 py-10 text-center">
          <span className="flex size-12 items-center justify-center rounded-2xl bg-neutral-100 text-neutral-700"><Loader2 className="size-5 animate-spin" /></span>
          <p className="mt-5 max-w-full truncate text-[14px] font-medium text-neutral-800">{files[0]?.name}</p>
          <p className="mt-2 text-[12px] text-neutral-600">{mock ? "正在创建演示课程" : documentMode ? "正在生成章节并打开课程" : "正在创建课程并打开课件"}</p>
        </div>
      ) : (
        <>
          <div className="px-6 pb-6 pt-5">
            <div className="grid gap-3 sm:grid-cols-2" role="group" aria-label="资料类型">
              <button
                type="button"
                aria-pressed={documentMode}
                onClick={() => setMode("summary")}
                className={cn("flex min-h-[116px] flex-col items-start rounded-xl border p-4 text-left outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-blue-500/60", documentMode ? "border-[#86a8ce] bg-[#f5f8fc]" : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50")}
              >
                <span className={cn("flex size-9 items-center justify-center rounded-lg", documentMode ? "bg-[#e4edf8] text-[#416c98]" : "bg-neutral-100 text-neutral-600")}><FileText className="size-[18px]" strokeWidth={1.7} /></span>
                <span className="mt-3 text-[14px] font-semibold">总结文档</span>
                <span className="mt-1 text-[11px] text-neutral-600">仅允许上传一个 MD 文档</span>
              </button>
              <button
                type="button"
                aria-pressed={!documentMode}
                onClick={() => setMode("courseware")}
                className={cn("flex min-h-[116px] flex-col items-start rounded-xl border p-4 text-left outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-blue-500/60", !documentMode ? "border-emerald-300 bg-emerald-50" : "border-neutral-200 bg-white hover:border-neutral-300 hover:bg-neutral-50")}
              >
                <span className={cn("flex size-9 items-center justify-center rounded-lg", !documentMode ? "bg-emerald-100 text-emerald-700" : "bg-neutral-100 text-neutral-600")}><Presentation className="size-[18px]" strokeWidth={1.7} /></span>
                <span className="mt-3 text-[14px] font-semibold">课件</span>
                <span className="mt-1 text-[11px] leading-4 text-neutral-600">PDF / PPT / DOC / MD</span>
              </button>
            </div>
            <input ref={documentRef} type="file" accept={DOCUMENT_ACCEPT} className="hidden" onChange={(event) => { choose("summary", event.target.files); event.currentTarget.value = ""; }} />
            <input ref={coursewareRef} type="file" multiple accept={COURSEWARE_ACCEPT} className="hidden" onChange={(event) => { choose("courseware", event.target.files); event.currentTarget.value = ""; }} />

            <button
              type="button"
              onClick={() => (documentMode ? documentRef : coursewareRef).current?.click()}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget as Node)) setDragging(false);
              }}
              onDrop={drop}
              className={cn("mt-4 flex min-h-[76px] w-full items-center justify-center gap-3 rounded-xl border border-dashed px-4 py-4 outline-none transition-colors duration-300 focus-visible:ring-2 focus-visible:ring-blue-500/60", dragging ? "border-blue-400 bg-blue-50/60" : "border-neutral-300 bg-neutral-50/60 hover:border-neutral-400 hover:bg-neutral-50")}
            >
              <Upload className="size-5 shrink-0 text-neutral-500" />
              <span className="text-[12px] font-medium text-neutral-700">拖放文件到此处</span>
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
