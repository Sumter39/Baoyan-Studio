"use client";

import { useEffect } from "react";
import { FileText, FolderOpen, ListTree, Loader2, NotebookPen, PanelLeftClose, PanelLeftOpen, Plus, Presentation } from "lucide-react";
import { cn } from "@/lib/utils";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { type CourseTab, type QuizSub, type WorkbenchChapter, type WorkbenchFile, QUIZ_ROWS } from "@/features/courses/workbench/tabs";

export function RailLeft({
  course,
  chapters,
  courseware,
  active,
  uploading,
  onCollapse,
  onOpenChapter,
  onOpenQuiz,
  onOpenFile,
  onUploadPick,
  uploadInputRef,
}: {
  course: { id: number; name: string };
  chapters: WorkbenchChapter[];
  courseware: WorkbenchFile[];
  active: CourseTab | null;
  uploading: boolean;
  onCollapse: () => void;
  onOpenChapter: (c: WorkbenchChapter) => void;
  onOpenQuiz: (sub: QuizSub) => void;
  onOpenFile: (f: WorkbenchFile) => void;
  onUploadPick: (list: FileList | null) => void;
  uploadInputRef: React.RefObject<HTMLInputElement | null>;
}) {
  const rowBase =
    "group flex w-full items-center gap-2 rounded-lg px-2 py-[6px] text-left transition-colors duration-150";
  const onRow =
    "bg-white font-medium text-[#171717] ring-1 ring-neutral-150 shadow-[0_1px_2px_#00000008]";
  const offRow = "text-neutral-600 hover:bg-neutral-50 hover:text-neutral-900";
  const headLabel = "text-[12px] font-semibold tracking-[-0.01em] text-[#404040]";
  const headCount = "ml-1.5 text-[10px] font-normal tabular-nums text-neutral-300";

  return (
    <aside className="flex h-full w-full flex-col pr-1">
      {/* 课程头：标题按主字排（两行截断），不做导航条目相 */}
      <header className="shrink-0 border-b border-neutral-100 px-3.5 pb-3 pt-3.5">
        <div className="flex items-start justify-between gap-1.5">
          <h2 className="line-clamp-2 text-[15px] font-semibold leading-[22px] tracking-[-0.01em] text-[#171717]">
            {course.name}
          </h2>
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label="收起"
                  onClick={onCollapse}
                  className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-300 transition-colors duration-300 hover:bg-neutral-100 hover:text-neutral-700"
                />
              }
            >
              <PanelLeftClose className="h-4 w-4" />
            </TooltipTrigger>
            <TooltipContent>收起侧栏</TooltipContent>
          </Tooltip>
        </div>
      </header>

      <div className="scrollbar-hide min-h-0 flex-1 overflow-y-auto px-2 pb-3">
        {/* 章节：编号就在标题里，行只留文字 */}
        <section className="pt-2">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>
              章节<span className={headCount}>{chapters.length}</span>
            </p>
          </div>
          <div className="mt-1 space-y-px">
            {chapters.map((c) => {
              const on = active?.kind === "chapter" && active.refId === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onOpenChapter(c)}
                  className={cn(rowBase, on ? onRow : offRow)}
                >
                  <span className="min-w-0 flex-1 truncate text-[12.5px] leading-5">{c.title}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 题集：三个并排入口，不占一整列 */}
        <section className="mt-4 border-t border-neutral-100 pt-3">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>题集</p>
          </div>
          <div className="mt-1.5 grid grid-cols-3 gap-1">
            {QUIZ_ROWS.map(({ sub, label, icon }) => {
              const on = active?.kind === "quiz" && active.refId === sub;
              const Icon = icon;
              return (
                <button
                  key={sub}
                  type="button"
                  onClick={() => onOpenQuiz(sub)}
                  className={cn(
                    "flex items-center justify-center gap-1 rounded-lg px-1 py-2 text-[11.5px] transition-colors duration-150",
                    on ? onRow : "bg-neutral-50 text-neutral-600 hover:bg-neutral-100 hover:text-neutral-900",
                  )}
                >
                  <Icon
                    className={cn(
                      "h-3.5 w-3.5 shrink-0",
                      sub === "wrong" ? "text-red-400" : on ? "text-neutral-600" : "text-neutral-400",
                    )}
                  />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* 课件：上传收在组头的加号里 */}
        <section className="mt-4 border-t border-neutral-100 pt-3">
          <div className="flex items-center justify-between px-2">
            <p className={headLabel}>
              课件<span className={headCount}>{courseware.length}</span>
            </p>
            <Tooltip>
              <TooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label="上传课件"
                    onClick={() => uploadInputRef.current?.click()}
                    className={cn(
                      "flex h-5 w-5 items-center justify-center rounded text-neutral-400 transition-colors duration-150 hover:bg-neutral-100 hover:text-neutral-700",
                      uploading && "pointer-events-none",
                    )}
                  />
                }
              >
                {uploading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              </TooltipTrigger>
              <TooltipContent>上传课件（PDF / PPTX）</TooltipContent>
            </Tooltip>
          </div>
          <div className="mt-1 space-y-px">
            {courseware.map((f) => {
              const on = active?.kind === "file" && active.refId === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => onOpenFile(f)}
                  className={cn(rowBase, on ? onRow : offRow)}
                >
                  <span className={cn("shrink-0", on ? "text-neutral-500" : "text-neutral-400")}>
                    {f.ext === "pptx" ? (
                      <Presentation className="h-3.5 w-3.5" />
                    ) : (
                      <FileText className="h-3.5 w-3.5" />
                    )}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[12px] leading-5">{f.name}</span>
                </button>
              );
            })}
          </div>
          <input
            ref={uploadInputRef}
            type="file"
            accept=".pdf,.pptx"
            multiple
            className="hidden"
            onChange={(e) => onUploadPick(e.target.files)}
          />
        </section>
      </div>
    </aside>
  );
}

/** 左栏收起态：48px 窄条，三组图标点开即展开 */
export function RailCollapsed({ hasChapters, onExpand }: { hasChapters: boolean; onExpand: () => void }) {
  const icons = [
    { icon: <ListTree className="h-4 w-4" />, title: "章节" },
    { icon: <NotebookPen className="h-4 w-4" />, title: "题集" },
    { icon: <FolderOpen className="h-4 w-4" />, title: "课件" },
  ];
  return (
    <div className="flex h-full w-full flex-col items-center gap-2 py-2">
      <button
        onClick={onExpand}
        title="展开"
        aria-label="展开侧栏"
        className="group flex size-9 items-center justify-center rounded-xl bg-white text-neutral-400 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors hover:text-neutral-600"
      >
        <PanelLeftOpen size={16} />
      </button>
      {icons.map(({ icon, title }) => (
        <button
          key={title}
          type="button"
          title={title}
          aria-label={title}
          onClick={onExpand}
          className={cn(
            "flex size-9 items-center justify-center rounded-xl transition-colors",
            hasChapters
              ? "text-neutral-400 hover:bg-white/70 hover:text-neutral-700"
              : "text-neutral-300",
          )}
        >
          {icon}
        </button>
      ))}
      <span
        className="flex flex-1 items-center gap-2 text-[11px] text-neutral-400"
        style={{ writingMode: "vertical-rl", letterSpacing: 4 }}
      >
        课程工作台
      </span>
    </div>
  );
}
