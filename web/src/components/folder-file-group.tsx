"use client";

import { Check, Download, Eye, FileText, GripVertical, Image as ImageIcon, Pencil, Upload, Wand2, Trash2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { fileUrl, type Preview } from "@/components/folder-preview";
import { cn } from "@/lib/utils";

export type FileRow = {
  id: number;
  name: string;
  path: string;
  ext: string;
  size: number;
  stored: boolean;
  group: string;
  kind: string;
  pageNo: number;
  hash: string;
  stale: boolean;
  sortOrder: number;
};

function fmtSize(b: number) {
  if (!b) return "—";
  if (b < 1024 * 1024) return `${(b / 1024).toFixed(0)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}

function kindIcon(row: FileRow) {
  if (row.kind === "image" || ["jpg", "jpeg", "png", "webp"].includes(row.ext))
    return ImageIcon;
  return FileText;
}

function cn2(...parts: (string | false | undefined)[]) {
  return parts.filter(Boolean).join(" ");
}

/** 单个文件组卡片：组头（拖拽把手/重命名/替换/删除）+ 源文件、PDF 版、逐页图片行 + 生成按钮 */
export function FolderFileGroup({
  group,
  rows,
  busy,
  isDone,
  cardProg,
  editing,
  onEditChange,
  onDragHandlePointerDown,
  onRename,
  onReplace,
  onDerive,
  onOpenPreview,
  onDownloadEach,
  onDelete,
}: {
  group: string;
  rows: FileRow[];
  /** 源文件忙碌（替换中或生成任务进行中） */
  busy: boolean;
  /** 刚生成完成（数秒内），显示「已完成」 */
  isDone: boolean;
  /** 进行中的生成任务进度（无 = 未在生成） */
  cardProg?: { pct: number; cap: number; label: string };
  editing: { id: number; value: string } | null;
  onEditChange: (v: { id: number; value: string } | null) => void;
  onDragHandlePointerDown: (e: React.PointerEvent<HTMLElement>) => void;
  onRename: (sourceId: number, name: string) => void;
  onReplace: (sourceId: number, file: File) => void;
  onDerive: (sourceId: number) => void;
  onOpenPreview: (p: Preview) => void;
  onDownloadEach: (images: { id: number; name: string }[]) => void;
  onDelete: (sourceId: number, group: string) => void;
}) {
  // 兜底：历史/导入数据可能没写 kind=source（例如只有一行 image），
  // 取不到源文件就退化为组内第一行，否则整组在正文里消失（侧栏计数却还算着它）
  const source = rows.find((r) => r.kind === "source") ?? rows[0];
  if (!source) return null;
  const derived = rows.filter((r) => r.id !== source.id);
  // 优先取有文件的 pdf 行，避免历史占位行干扰
  const pdf =
    derived.find((r) => r.kind === "pdf" && r.stored) ??
    derived.find((r) => r.kind === "pdf");
  const images = derived
    .filter((r) => r.kind === "image")
    .sort((a, b) => a.pageNo - b.pageNo);
  const staleWithFile = derived.filter((r) => r.stale && r.stored).length;
  const editingThis = editing?.id === source.id;
  const isPdfSource = source.ext === "pdf";
  const isImageSource = ["jpg", "jpeg", "png", "webp"].includes(source.ext);
  // 只有 PDF/Word 源支持生成（xlsx/pptx/md 等没有转换管线）
  const canDerive = isPdfSource || source.ext === "doc" || source.ext === "docx";

  return (
    <>
    {/* 组头：拖拽把手 + 名称（可重命名）+ 状态 + 操作 */}
    <div className="flex flex-wrap items-center gap-2">
      <span
        onPointerDown={onDragHandlePointerDown}
        style={{ touchAction: "none" }}
        title="拖动排序"
        className="flex size-6 cursor-grab items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-600 active:cursor-grabbing"
      >
        <GripVertical size={13} />
      </span>
      {editingThis ? (
        <>
          <input
            autoFocus
            value={editing.value}
            onChange={(e) => onEditChange({ id: source.id, value: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && editing.value.trim())
                onRename(source.id, editing.value.trim());
              if (e.key === "Escape") onEditChange(null);
            }}
            className="h-7 w-52 rounded-md border border-border-subtle px-2 text-[13px] outline-none focus:ring-2 focus:ring-black/20"
          />
          <button
            onClick={() => editing.value.trim() && onRename(source.id, editing.value.trim())}
            className="flex size-7 items-center justify-center rounded-md text-neutral-600 hover:bg-neutral-100"
            title="保存"
          >
            <Check size={14} />
          </button>
        </>
      ) : (
        <>
          <span className="text-[13.5px] font-semibold text-content-emphasis">
            {group}
          </span>
          <button
            onClick={() => onEditChange({ id: source.id, value: group })}
            className="flex size-6 items-center justify-center rounded-md text-neutral-400 hover:bg-neutral-100 hover:text-neutral-700"
            title="重命名"
          >
            <Pencil size={12} />
          </button>
        </>
      )}
      {staleWithFile > 0 ? (
        <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-700">
          已过期
        </span>
      ) : null}
      <label
        className={cn2(
          "ml-auto flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-border-subtle px-2 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50",
          busy ? "pointer-events-none opacity-50" : "",
        )}
      >
        <Upload size={12} />
        替换源文件
        <input
          type="file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onReplace(source.id, f);
            e.target.value = "";
          }}
        />
      </label>
      <button
        onClick={() => onDelete(source.id, group)}
        disabled={busy}
        title="删除"
        className="flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50"
      >
        <Trash2 size={13} />
      </button>
    </div>

    {/* 文件行 */}
    <div className="mt-2.5 flex flex-col gap-1">
      {/* 源文件：预览优先用组内 PDF 版（doc/docx），下载永远是源文件本身 */}
      <FileLine
        icon={kindIcon(source)}
        name={source.name}
        size={source.stored ? source.size : undefined}
        status={source.stored ? undefined : "missing"}
        suffix="源文件"
        preview={
          source.stored
            ? source.ext === "docx"
              ? { kind: "docx", id: source.id, name: source.name }
              : isImageSource
                ? {
                    kind: "gallery",
                    name: source.name,
                    images: [{ id: source.id, name: source.name }],
                  }
                : source.ext === "doc"
                  ? pdf?.stored
                    ? {
                        kind: "pdf",
                        id: pdf.id,
                        name: source.name,
                        via: "以组内 PDF 版预览",
                      }
                    : { kind: "doc", id: source.id, name: source.name }
                  : isPdfSource
                    ? { kind: "pdf", id: source.id, name: source.name }
                    : undefined
            : undefined
        }
        download={source.stored ? { id: source.id, name: source.name } : undefined}
        onPreview={onOpenPreview}
      />

      {/* PDF 版行（PDF/图片源不重复显示；不可生成类型没有 PDF 版就不显示占位） */}
      {!isPdfSource &&
        !isImageSource &&
        (pdf ? (
          <FileLine
            icon={FileText}
            name={pdf.name}
            size={pdf.stored ? pdf.size : undefined}
            status={!pdf.stored ? "missing" : pdf.stale ? "stale" : undefined}
            preview={
              pdf.stored ? { kind: "pdf", id: pdf.id, name: pdf.name } : undefined
            }
            download={
              pdf.stored ? { id: pdf.id, name: pdf.name } : undefined
            }
            onPreview={onOpenPreview}
          />
        ) : canDerive ? (
          <FileLine icon={FileText} name={`${group}.pdf`} status="missing" />
        ) : null)}

      {/* 逐页图片：合并为一行区间显示 */}
      {images.length > 0 ? (
        <FileLine
          icon={ImageIcon}
          name={
            images.length === 1
              ? images[0].name
              : `${group}_image-01 ~ ${String(images.length).padStart(2, "0")}.png`
          }
          size={images.reduce((sum, r) => sum + r.size, 0)}
          status={images.some((r) => r.stale) ? "stale" : undefined}
          preview={{
            kind: "gallery",
            name: `${group}（${images.length} 页）`,
            images: images.map((r) => ({ id: r.id, name: r.name })),
          }}
          onPreview={onOpenPreview}
          onDownloadEach={() =>
            onDownloadEach(images.map((r) => ({ id: r.id, name: r.name })))
          }
        />
      ) : !isImageSource && canDerive ? (
        <FileLine icon={ImageIcon} name={`${group}_image.png`} status="missing" />
      ) : null}

      {/* 生成按钮：仅 PDF/Word 源显示；有缺失（缺 pdf 或缺图片）即显示，PDF 源只差图片时文案不同；完成后显示「已完成」数秒。
          生成中哪怕数据还是旧的（图片行尚未从服务端刷回来）也要显示，否则进度条根本没位置 */}
      {isDone ||
      !!cardProg ||
      (canDerive &&
        !isPdfSource &&
        (!pdf || !pdf.stored || pdf.stale || images.length === 0)) ||
      (isPdfSource && images.length === 0) ? (
        (() => {
          const pct = cardProg ? Math.min(100, cardProg.pct) : 0;
          if (isDone) {
            return (
              <span
                className="relative mt-1 inline-flex h-7 w-fit items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 text-[12px] font-medium text-emerald-700 shadow-[0_0_12px_rgba(16,185,129,0.3)]"
                style={{ animation: "fade-in 200ms ease-out" }}
              >
                <Check size={12} /> 已完成
              </span>
            );
          }
          return (
            <span
              className="relative mt-1 inline-flex w-fit rounded-lg isolate"
              style={
                cardProg
                  ? { boxShadow: "0 0 14px rgba(139, 92, 246, 0.45)" }
                  : undefined
              }
            >
              {cardProg ? (
                <span className="pointer-events-none absolute -inset-[1.5px] z-0 overflow-hidden rounded-lg">
                  <span
                    className="absolute left-1/2 top-1/2 size-[300%] -translate-x-1/2 -translate-y-1/2 animate-spin"
                    style={{
                      background:
                        "conic-gradient(from 0deg, transparent 0deg, #22d3ee 50deg, #3b82f6 100deg, #8b5cf6 150deg, #ec4899 200deg, #f59e0b 250deg, transparent 310deg)",
                    }}
                  />
                </span>
              ) : null}
              <button
                onClick={() => onDerive(source.id)}
                disabled={!!cardProg}
                style={cardProg ? { backgroundColor: "#fff" } : undefined}
                className="relative z-10 flex h-7 w-fit items-center gap-1 overflow-hidden rounded-lg border border-border-subtle px-2 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50 disabled:opacity-80"
              >
                {cardProg ? (
                  <span
                    aria-hidden
                    className="absolute inset-y-0 left-0 bg-[#ede9fe]"
                    style={{ width: `${pct}%`, transition: "width 450ms ease-out" }}
                  />
                ) : null}
                <span className="relative z-10 flex items-center gap-1">
                  <Wand2
                    size={12}
                    style={
                      cardProg
                        ? { animation: "wand-wiggle 0.9s ease-in-out infinite" }
                        : undefined
                    }
                  />
                  {cardProg
                    ? cardProg.label
                    : isPdfSource || (pdf && pdf.stored && !pdf.stale)
                      ? "生成逐页图片"
                      : "生成 PDF 与逐页图片"}
                </span>
              </button>
            </span>
          );
        })()
      ) : null}
    </div>
    </>
  );
}

function FileLine({
  icon: Icon,
  name,
  size,
  suffix,
  status,
  preview,
  download,
  onPreview,
  onDownloadEach,
}: {
  icon: typeof FileText;
  name: string;
  size?: number;
  /** 名称后的补充说明（如「源文件」「N 页」） */
  suffix?: string;
  /** stale = 已过期（取代大小位），missing = 缺失 */
  status?: "stale" | "missing";
  /** 预览目标（无可预览时不显示预览按钮） */
  preview?: { kind: string; id?: number; name: string; via?: string; images?: { id: number; name: string }[] };
  /** 下载目标（缺省 = 无下载按钮） */
  download?: { id: number; name: string };
  onPreview?: (p: Preview) => void;
  /** 逐个下载回调（合并的图片行使用） */
  onDownloadEach?: () => void;
}) {
  return (
    <TooltipProvider delay={300}>
      <Tooltip>
        <div className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors hover:bg-neutral-50">
          <Icon size={13} className="shrink-0 text-neutral-400" />
          <TooltipTrigger render={<span className="min-w-0 flex-1 cursor-default truncate text-[13px] leading-5 text-neutral-900" />}>
            {name}
            {suffix ? <span className="text-neutral-400"> · {suffix}</span> : null}
          </TooltipTrigger>
      {preview || download || onDownloadEach ? (
        <span className="flex shrink-0 items-center gap-0.5">
          {preview ? (
            <button
              onClick={() => {
                if (preview.kind === "gallery" && preview.images) {
                  onPreview?.({ kind: "gallery", name: preview.name, images: preview.images });
                } else if (preview.id) {
                  onPreview?.({
                    kind:
                      preview.kind === "docx" ? "docx" : preview.kind === "doc" ? "doc" : "pdf",
                    id: preview.id,
                    name: preview.name,
                  });
                }
              }}
              title="预览"
              className="flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <Eye size={13} />
            </button>
          ) : null}
          {onDownloadEach ? (
            <button
              onClick={onDownloadEach}
              title="逐页下载"
              className="flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <Download size={13} />
            </button>
          ) : download ? (
            <a
              href={fileUrl(download.id, true)}
              download={download.name}
              title="下载"
              className="flex size-6 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <Download size={13} />
            </a>
          ) : null}
        </span>
      ) : null}
      <span className="w-20 shrink-0 text-right">
        {status === "stale" ? (
          <span className="rounded-md bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-amber-700">
            已过期
          </span>
        ) : status === "missing" ? (
          <span className="rounded-md bg-red-50 px-1.5 py-0.5 text-[11px] font-medium leading-4 text-red-600">
            缺失
          </span>
        ) : size !== undefined ? (
          <span className="text-[12px] tabular-nums text-neutral-400">{fmtSize(size)}</span>
        ) : null}
      </span>
      </div>
        <TooltipContent side="top">{name}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
