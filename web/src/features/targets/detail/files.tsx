"use client";

import { Tip } from "@/components/ui/tooltip";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { Fragment, useRef, useState } from "react";
import { Download, ExternalLink, Eye, FileText, Pencil, Trash2, Upload } from "lucide-react";
import { PopConfirm } from "@/components/ui/popconfirm";
import { cn } from "@/lib/utils";
import { reorderRows } from "@/lib/reorder";
import { useCardDrag } from "@/hooks/use-card-drag";
import { deleteTargetFile, renameTargetFile } from "@/app/actions";

/** 附件行数据形状（ loose 与专业内附件共用） */
export type FileRow = {
  id: number;
  majorId: number;
  docKey: string;
  name: string;
  ext: string;
  size: number;
  storedPath: string;
};

export type DetailTarget = {
  id: number;
  school: string;
  channel: string;
  link: string;
};

const kb = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`);

export const fileUrl = (id: number, download = false) => `/api/targets/file?id=${id}${download ? "&dl=1" : ""}`;

/** 链接打开按钮：嵌在输入框内侧右下，默认灰底、悬停蓝底白字带投影 */
export function LinkOpen({ href, title }: { href: string; title: string }) {
  return (
    <Tip label={title}>
      <a
        href={href}
        target="_blank"
        rel="noreferrer"
        className="absolute right-1.5 top-1/2 flex size-6 -translate-y-1/2 items-center justify-center rounded-md bg-neutral-100 text-neutral-500 shadow-sm transition-all hover:bg-blue-600 hover:text-white hover:shadow-[0_2px_10px_#2563eb59]"
      >
        <ExternalLink size={12} />
      </a>
    </Tip>
  );
}

/* --------------------------------------------------------- 文件行 + 上传 */

export function FileRowList({
  targetId,
  files,
  onRefresh,
  onPreview,
}: {
  targetId: number;
  files: FileRow[];
  onRefresh: () => void;
  onPreview: (f: FileRow) => void;
}) {
  /** 就地重命名：input 直接盖住文件名，Enter/失焦保存、Esc 取消 */
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);

  // 拖动排序：把手是最左侧的文件图标，松手后按新顺序落库
  const { listRef, ordered, ...drag } = useCardDrag({
    keys: files.map((f) => String(f.id)),
    onPersist: async (ordered) => {
      if (await reorderRows("targetFile", ordered.map(Number))) onRefresh();
    },
  });

  const commit = (f: FileRow) => {
    const value = editing?.id === f.id ? editing.value.trim() : "";
    setEditing(null);
    if (!value || value === f.name) return;
    void renameTargetFile(f.id, targetId, value).then(onRefresh);
  };

  return (
    <div ref={listRef} className="flex flex-col gap-1">
      {ordered.map((key) => {
        const f = files.find((x) => String(x.id) === key);
        if (!f) return null;
        const active = drag.isActive(key);
        return (
          <Fragment key={key}>
            {/* 拖动时原地转 fixed 跟随指针（节点不能换位，否则 pointer capture 丢失） */}
            <div
              ref={drag.setCardEl(key)}
              data-drag-card
              data-key={key}
              className={cn(
                "flex items-center gap-1.5 rounded-md py-0.5 text-[11px]",
                active && "z-50 cursor-grabbing bg-white shadow-[0_8px_22px_-8px_rgba(16,24,40,0.35)]",
              )}
              style={
                active ? { position: "fixed", width: drag.width, left: 0, top: 0, willChange: "transform" } : undefined
              }
            >
              <Tip label="拖动排序">
                <span
                  onPointerDown={(e) => drag.onHandlePointerDown(e, key)}
                  style={{ touchAction: "none" }}
                  className="flex size-4 shrink-0 cursor-grab items-center justify-center rounded text-neutral-300 transition-colors hover:text-neutral-600 active:cursor-grabbing"
                >
                  <FileText size={10} />
                </span>
              </Tip>
              {editing?.id === f.id ? (
                <input
                  autoFocus
                  data-rename
                  value={editing.value}
                  onChange={(e) => setEditing({ id: f.id, value: e.target.value })}
                  onFocus={(e) => e.currentTarget.select()}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") commit(f);
                    if (e.key === "Escape") setEditing(null);
                  }}
                  onBlur={() => commit(f)}
                  className="min-w-0 flex-1 rounded border border-neutral-300 bg-white px-1 py-0.5 text-[11px] text-neutral-800 outline-none focus:ring-2 focus:ring-black/10"
                />
              ) : (
                <OverflowTip
                  label={f.name}
                  side="top"
                  sideOffset={6}
                  caret={false}
                  maxWidth={320}
                  className="px-2 py-1 text-xs leading-4"
                >
                  {(ref) => (
                    <button
                      ref={ref}
                      onClick={() => onPreview(f)}
                      className="min-w-0 flex-1 truncate text-left text-neutral-600 transition-colors hover:text-neutral-900"
                    >
                      {f.name}
                    </button>
                  )}
                </OverflowTip>
              )}
              <span className="shrink-0 tabular-nums text-neutral-400">{kb(f.size)}</span>
              <Tip label="预览">
                <button
                  onClick={() => onPreview(f)}
                  className="flex size-4 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:text-blue-600"
                >
                  <Eye size={11} />
                </button>
              </Tip>
              <Tip label="下载">
                <a
                  href={fileUrl(f.id, true)}
                  className="flex size-4 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:text-neutral-800"
                >
                  <Download size={11} />
                </a>
              </Tip>
              <Tip label="重命名">
                <button
                  onClick={() => setEditing({ id: f.id, value: f.name })}
                  className="flex size-4 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:text-neutral-800"
                >
                  <Pencil size={10} />
                </button>
              </Tip>
              <PopConfirm
                title={`删除「${f.name}」？`}
                description="删除后无法恢复。"
                triggerTitle="删除"
                triggerClass="flex size-4 shrink-0 items-center justify-center rounded text-neutral-300 transition-colors hover:text-red-600"
                onConfirm={async () => {
                  await deleteTargetFile(f.id, targetId);
                  onRefresh();
                }}
              >
                <Trash2 size={11} />
              </PopConfirm>
            </div>
            {active ? (
              <div
                aria-hidden
                data-drag-placeholder
                style={{ height: drag.height }}
                className="rounded-md border-2 border-dashed border-border-subtle bg-neutral-50/60"
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}

export function UploadButton({
  onPick,
  busy,
  label,
}: {
  onPick: (files: File[]) => void;
  busy: boolean;
  label: string;
}) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        onClick={() => ref.current?.click()}
        disabled={busy}
        className="flex h-6 w-fit items-center gap-1 rounded border border-dashed border-neutral-300 px-1.5 text-[10px] text-neutral-500 transition-colors hover:border-neutral-400 hover:text-neutral-700 disabled:opacity-50"
      >
        <Upload size={10} /> {busy ? "上传中…" : label}
      </button>
      <input
        ref={ref}
        type="file"
        multiple
        className="hidden"
        onChange={(e) => {
          // 先取走文件再清 value：重选同名文件也能再次触发 onChange
          const files = Array.from(e.target.files ?? []);
          e.target.value = "";
          if (files.length) onPick(files);
        }}
      />
    </>
  );
}

/* ------------------------------------------------------------- 专业卡片 */

/** 进度的三层：每层是一个选择节点，pass = 跳层默认完成时展示的肯定项 */
