"use client";

import { useRef, useState } from "react";
import { Loader2, Plus, Search } from "lucide-react";
import { FileTypeIcon } from "@/components/file-type-icon";
import { TooltipProvider } from "@/components/ui/tooltip";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { type MaterialFile } from "@/lib/materials";
import { fmtSize } from "@/lib/utils";

/** 材料选件列表（附件菜单与邮件材料库弹层共用）：sticky 搜索框（命中名称或分类）
 *  + 按分类分组 + 文件行（超宽截断、tooltip 兜底）+ 空态。外壳与动画由调用方提供。
 *  搜索词内聚在本组件：弹层关闭重开即清空。搜索框与空态文案可由调用方按场景改写（课件选件等）。
 *  传 upload 则在底部渲染「+ 上传本地文件」行（文书附件菜单与课件附件菜单同款）：
 *  accept 不传 = 不限类型；uploading 时转圈禁点。 */
export function MaterialPicker({
  files,
  onPick,
  placeholder = "搜索材料…",
  emptyText = "没有匹配的材料",
  upload,
}: {
  files: MaterialFile[];
  onPick: (f: MaterialFile) => void;
  placeholder?: string;
  emptyText?: string;
  upload?: { onPick: (files: File[]) => void; accept?: string; uploading?: boolean };
}) {
  const [query, setQuery] = useState("");
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const q = query.trim().toLowerCase();
  const hit = files.filter((f) => !q || f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q));
  const groups = new Map<string, MaterialFile[]>();
  for (const f of hit) {
    const list = groups.get(f.category) ?? [];
    list.push(f);
    groups.set(f.category, list);
  }

  return (
    <>
      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border-subtle bg-white px-1.5 py-1">
        <Search size={11} className="shrink-0 text-neutral-400" />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={placeholder}
          className="h-6 w-full rounded bg-neutral-50 px-1.5 text-[11.5px] outline-none focus:bg-neutral-100"
        />
      </div>
      <div className="max-h-56 overflow-y-auto py-1">
        {[...groups.entries()].map(([cat, list]) => (
          <div key={cat}>
            <div className="px-2 pb-0.5 pt-1.5 text-[10px] text-neutral-400">{cat}</div>
            {list.map((f) => (
              <TooltipProvider key={f.id}>
                <OverflowTip label={f.name} side="top" sideOffset={8}>
                  {(ref) => (
                    <button
                      type="button"
                      onClick={() => onPick(f)}
                      className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-[12px] transition-colors hover:bg-neutral-100"
                    >
                      <span className="flex min-w-0 cursor-default items-center gap-1.5">
                        <FileTypeIcon ext={f.ext} size={13} />
                        <span ref={ref} className="min-w-0 truncate text-content-default">{f.name}</span>
                      </span>
                      <span className="shrink-0 text-[10px] text-neutral-400">{fmtSize(f.size)}</span>
                    </button>
                  )}
                </OverflowTip>
              </TooltipProvider>
            ))}
          </div>
        ))}
        {hit.length === 0 ? <p className="px-2.5 py-2 text-[11.5px] text-neutral-400">{emptyText}</p> : null}
      </div>
      {upload ? (
        <>
          <button
            type="button"
            onClick={() => uploadInputRef.current?.click()}
            disabled={upload.uploading}
            className="flex w-full items-center gap-1.5 border-t border-border-subtle px-2.5 py-2 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50 disabled:cursor-not-allowed disabled:text-neutral-300"
          >
            {upload.uploading ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
            上传本地文件
          </button>
          <input
            ref={uploadInputRef}
            type="file"
            multiple
            hidden
            accept={upload.accept}
            onChange={(e) => {
              upload.onPick(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
        </>
      ) : null}
    </>
  );
}
