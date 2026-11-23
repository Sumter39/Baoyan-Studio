"use client";

import { BookOpen, Loader2 } from "lucide-react";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

/** 课程主页的「上传复习资料」入口：一个 .md 开课，随行的图片登记为 MD 插图 */
export function CourseUploadTile() {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onPick(list: FileList | null) {
    if (!list?.length || busy) return;
    const fd = new FormData();
    for (const f of Array.from(list)) fd.append("files", f);
    setBusy(true);
    try {
      const res = await fetch("/api/learn/courses", { method: "POST", body: fd });
      const j = (await res.json()) as { ok: boolean; id?: number; error?: string };
      if (!j.ok) {
        toast.error(j.error ?? "建课失败");
        return;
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

  return (
    <label
      className={cn(
        "group flex min-h-[218px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-neutral-300 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-neutral-400 hover:shadow-[0_4px_16px_#0000000a]",
        busy && "pointer-events-none opacity-70",
      )}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400 transition-colors duration-300 group-hover:bg-neutral-900 group-hover:text-white">
        {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <BookOpen className="h-5 w-5" />}
      </span>
      <p className="text-[13px] font-medium text-neutral-700">
        {busy ? "正在解析章节" : "上传复习资料"}
      </p>
      <span className="rounded bg-neutral-50 px-1.5 py-0.5 text-[9px] text-neutral-400 ring-1 ring-neutral-150">
        MD
      </span>
      <input
        ref={inputRef}
        type="file"
        accept=".md,.png,.jpg,.jpeg,.webp,.gif"
        multiple
        className="hidden"
        onChange={(e) => void onPick(e.target.files)}
      />
    </label>
  );
}
