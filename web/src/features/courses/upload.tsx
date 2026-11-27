"use client";

import { BookOpen, Loader2, Presentation } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { COURSEWARE_ACCEPT } from "@/features/courses/workbench/tabs";

/** 建课两个入口，类型划分与解析白名单一致（见 docs/课程学习/课件生成.md）：
 *  入口一收结构化文档全集（md 别名 / docx，图片随行按 md 引用登记）；
 *  入口二收页面型课件全集（pdf / pptx 系，无 md 时建空文档课程）。 */
const ENTRIES = [
  {
    key: "doc",
    icon: BookOpen,
    title: "上传复习资料",
    badge: "复习文档：MD · DOCX",
    /** 建课方式：首个文档作正文开课（summary）/ 全部登记为课件行（courseware） */
    mode: "summary",
    accept: ".md,.markdown,.mdx,.docx,.docm,.png,.jpg,.jpeg,.webp,.gif",
    busyText: "正在解析章节",
  },
  {
    key: "courseware",
    icon: Presentation,
    title: "上传课件",
    badge: "课件：PDF · PPTX",
    mode: "courseware",
    accept: COURSEWARE_ACCEPT,
    busyText: "正在建课",
  },
] as const;

function UploadTile({ entry }: { entry: (typeof ENTRIES)[number] }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onPick(list: FileList | null) {
    if (!list?.length || busy) return;
    const fd = new FormData();
    for (const f of Array.from(list)) fd.append("files", f);
    fd.append("mode", entry.mode);
    setBusy(true);
    try {
      const res = await fetch("/api/learn/courses", { method: "POST", body: fd });
      const j = (await res.json()) as { ok: boolean; id?: number; error?: string; ignored?: { name: string; reason: string }[] };
      if (!j.ok) {
        toast.error(j.error ?? "建课失败");
        return;
      }
      if (j.ignored?.length) {
        toast.error(j.ignored.map((f) => `${f.name}：${f.reason}`).join("；"));
      }
      toast.success("课程已创建");
      router.push(`/learn/${j.id}`);
    } catch {
      toast.error("建课失败");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  const Icon = entry.icon;
  return (
    <label
      className={cn(
        "group flex min-h-[150px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-300 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-[0_4px_16px_#0000000a]",
        busy && "pointer-events-none opacity-70",
      )}
    >
      <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400 transition-colors duration-300 group-hover:bg-neutral-900 group-hover:text-white">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
      </span>
      <p className="text-[13px] font-medium text-neutral-700">{busy ? entry.busyText : entry.title}</p>
      <span className="rounded bg-neutral-50 px-1.5 py-0.5 text-[9px] text-neutral-400 ring-1 ring-neutral-150">
        {entry.badge}
      </span>
      <input
        ref={inputRef}
        type="file"
        accept={entry.accept}
        multiple
        className="hidden"
        onChange={(e) => void onPick(e.target.files)}
      />
    </label>
  );
}

/** 课程主页的上传入口：双瓦片（复习文档 / 课件），与解析白名单一一对应 */
export function CourseUploadTile() {
  return (
    <>
      {ENTRIES.map((entry) => (
        <UploadTile key={entry.key} entry={entry} />
      ))}
    </>
  );
}
