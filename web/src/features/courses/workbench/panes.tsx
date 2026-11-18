"use client";

import { ChevronDown, Download, FileText, ListTree, MessageSquare, NotebookPen, Presentation, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { Popover } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { type FigureMap, MarkdownView } from "@/features/courses/md-view";
import { type CourseTab, type QuizSub, type WorkbenchChapter, type WorkbenchFile, QUIZ_ROWS, tabId } from "@/features/courses/workbench/tabs";

function tabIcon(t: CourseTab) {
  if (t.kind === "chapter") return <ListTree className="h-3.5 w-3.5" />;
  if (t.kind === "quiz") return <NotebookPen className="h-3.5 w-3.5" />;
  return t.ext === "pptx" ? <Presentation className="h-3.5 w-3.5" /> : <FileText className="h-3.5 w-3.5" />;
}

/** 标签条：浏览器式 —— 激活页白底连内容区，中键关闭，右侧菜单关其他/所有 */
export function TabStrip({
  tabs,
  activeId,
  chatAvailable,
  chatOpen,
  onToggleChat,
  onSelect,
  onClose,
  onCloseOthers,
  onCloseAll,
}: {
  tabs: CourseTab[];
  activeId: string;
  chatAvailable: boolean;
  chatOpen: boolean;
  onToggleChat: () => void;
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  onCloseOthers: () => void;
  onCloseAll: () => void;
}) {
  return (
    <div className="flex h-10 shrink-0 items-stretch border-b border-neutral-150 bg-neutral-100/70 pr-1.5 pt-1.5">
      <div className="flex min-w-0 flex-1 items-end gap-1 overflow-x-auto pl-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
        {tabs.map((t) => {
          const on = t.id === activeId;
          return (
            <div
              key={t.id}
              role="tab"
              aria-selected={on}
              onClick={() => onSelect(t.id)}
              onAuxClick={(e) => {
                if (e.button === 1) {
                  e.preventDefault();
                  onClose(t.id);
                }
              }}
              className={cn(
                "group flex h-[34px] min-w-0 max-w-[220px] shrink-0 cursor-pointer items-center gap-1.5 rounded-t-lg border px-2.5 text-[12px] transition-colors duration-150",
                on
                  ? "-mb-px border-neutral-150 border-b-transparent bg-white font-medium text-[#171717]"
                  : "border-transparent text-neutral-500 hover:bg-white/70 hover:text-neutral-800",
              )}
            >
              <span className={cn("shrink-0", on ? "text-neutral-500" : "text-neutral-400")}>{tabIcon(t)}</span>
              <span className="min-w-0 flex-1 truncate text-left">{t.title}</span>
              <button
                type="button"
                aria-label="关闭标签"
                onClick={(e) => {
                  e.stopPropagation();
                  onClose(t.id);
                }}
                className={cn(
                  "shrink-0 rounded p-0.5 text-neutral-400 transition-all duration-150 hover:bg-neutral-200 hover:text-neutral-700",
                  on ? "opacity-100" : "opacity-0 group-hover:opacity-100",
                )}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-0.5 pb-0.5 pl-1.5">
        {chatAvailable ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <button
                  type="button"
                  aria-label={chatOpen ? "收起辅助对话" : "展开辅助对话"}
                  onClick={onToggleChat}
                  className={cn(
                    "flex h-7 w-7 items-center justify-center rounded-md transition-colors duration-150",
                    chatOpen
                      ? "bg-white text-neutral-800 shadow-[0_1px_2px_#00000008]"
                      : "text-neutral-400 hover:bg-white/70 hover:text-neutral-700",
                  )}
                />
              }
            >
              <MessageSquare className="h-3.5 w-3.5" />
            </TooltipTrigger>
            <TooltipContent>{chatOpen ? "收起辅助对话" : "展开辅助对话"}</TooltipContent>
          </Tooltip>
        ) : null}
        <Popover
          summary={<ChevronDown className="h-3.5 w-3.5" />}
          summaryAriaLabel="标签操作"
          summaryClass="flex h-7 w-7 items-center justify-center rounded-md text-neutral-400 transition-colors duration-150 hover:bg-white/70 hover:text-neutral-700"
          panelClass="w-36 py-1"
          portal={true}
        >
          {(close) => (
            <>
              <button
                type="button"
                disabled={tabs.length < 2}
                onClick={() => {
                  onCloseOthers();
                  close();
                }}
                className="w-full px-3 py-1.5 text-left text-[12px] text-neutral-700 transition-colors hover:bg-neutral-50 disabled:text-neutral-300 disabled:hover:bg-transparent"
              >
                关闭其他标签
              </button>
              <button
                type="button"
                disabled={!tabs.length}
                onClick={() => {
                  onCloseAll();
                  close();
                }}
                className="w-full px-3 py-1.5 text-left text-[12px] text-neutral-700 transition-colors hover:bg-neutral-50 disabled:text-neutral-300 disabled:hover:bg-transparent"
              >
                关闭所有标签
              </button>
            </>
          )}
        </Popover>
      </div>
    </div>
  );
}

/** 章节正文：单列排版，右栏对话留给提问 */
export function ChapterView({ chapter, figureMap }: { chapter?: WorkbenchChapter; figureMap: FigureMap }) {
  if (!chapter) return null;
  return (
    <div className="h-full overflow-y-auto">
      <article className="mx-auto max-w-[860px] px-8 pb-16 pt-7">
        <h1 className="text-[21px] font-semibold tracking-[-0.015em] text-[#171717]">{chapter.title}</h1>
        <div className="mt-1">
          <MarkdownView content={chapter.content} figureMap={figureMap} />
        </div>
      </article>
    </div>
  );
}

/** 课件：PDF 走浏览器原生预览；PPTX 浏览器渲染不了，给下载出口 */
export function FileView({ file }: { file?: WorkbenchFile }) {
  if (!file) return null;
  if (file.ext === "pdf") {
    return <iframe key={file.id} src={`/api/learn/files/${file.id}`} title={file.name} className="h-full w-full border-0" />;
  }
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
        <Presentation className="h-5 w-5" />
      </span>
      <p className="max-w-[420px] truncate text-[13px] text-neutral-600">{file.name}</p>
      <a
        href={`/api/learn/files/${file.id}`}
        download={file.name}
        className="inline-flex items-center gap-1.5 rounded-lg bg-neutral-900 px-3 py-1.5 text-[12px] text-white transition-colors duration-300 hover:bg-neutral-700"
      >
        <Download className="h-3.5 w-3.5" />
        下载打开
      </a>
    </div>
  );
}

/** 题集占位：练习 / 错题 / 收藏的结构先立住，具体玩法待定稿 */
export function QuizPlaceholder({ sub }: { sub: QuizSub }) {
  const row = QUIZ_ROWS.find((r) => r.sub === sub) ?? QUIZ_ROWS[0];
  const Icon = row.icon;
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-neutral-100 text-neutral-400">
        <Icon className={cn("h-5 w-5", sub === "wrong" && "text-red-300")} />
      </span>
      <p className="text-[12px] text-neutral-400">{row.label} · 题集定稿后接入</p>
    </div>
  );
}

/** 左栏展开态：课程头 + 章节 / 题集 / 课件 三组（上传收在课件组头，选中行用描边卡片） */