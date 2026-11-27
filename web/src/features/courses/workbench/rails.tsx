"use client";

import { useMemo, useState, type CSSProperties, type ReactNode } from "react";
import {
  BookOpen,
  ChevronRight,
  FolderOpen,
  GitBranch,
  ListChecks,
  Loader2,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plus,
  Settings,
  Trash2,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useScrollMemory } from "@/hooks/use-scroll-memory";
import { IconBooks, IconNewChat } from "@/components/icons";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Tip } from "@/components/ui/tooltip";
import { OverflowTip } from "@/components/ui/overflow-tip";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuAction,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
} from "@/components/ui/sidebar";
import { chapterAnchor, chapterAnchorPrefix, parseHeadings, type ParsedHeading } from "@/features/courses/md";
import { type CourseThread } from "@/features/courses/chat/use-course-chat";
import {
  COURSEWARE_ACCEPT,
  type CourseTab,
  type QuizSub,
  type WorkbenchChapter,
  type WorkbenchFile,
  QUIZ_ROWS,
} from "@/features/courses/workbench/tabs";

/** 左栏折叠记忆：章节组 / 课件组 / 已展开小节的章 */
export type NavState = { chaptersOpen: boolean; coursewareOpen: boolean; threadsOpen: boolean; expanded: number[] };

const groupLabel = "h-9 gap-1.5 px-2 text-sm font-semibold text-[#171717] [&>svg]:size-4";
const groupTrigger = "hover:bg-sidebar-accent";
const rowText = "text-sm text-[#404040] data-active:font-medium data-active:text-[#171717]";
const rowIcon = "text-current opacity-40";
// 彩色文件图标（FileTypeIcon）不吃文字色也不打折，与管理页同一视觉
const rowIconFile = "";
/** 题集三行图标（实色 2.5 描线，不吃行内 40% 淡化）：练习=书卷金卡其（用户截图采样）、错题=红、收藏=琥珀金 */
const quizIconColor: Record<QuizSub, string> = {
  practice: "text-[#b08850] stroke-[2.5] opacity-100",
  wrong: "text-red-400 stroke-[2.5] opacity-100",
  fav: "text-amber-500 stroke-[2.5] opacity-100",
};
/** 展开箭头统一动效：悬停预览下一状态，点击后锁定到指针离开 */
const toggleChevron = (open: boolean, locked: boolean) =>
  cn(
    "transition-transform duration-200 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover/toggle:scale-110",
    open && "rotate-90",
    !locked && (open ? "group-hover/toggle:rotate-0" : "group-hover/toggle:rotate-90"),
  );
function TruncatedRow({
  label,
  icon,
  isActive,
  onClick,
  className,
}: {
  label: string;
  icon?: ReactNode;
  isActive?: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <OverflowTip label={label} side="right" sideOffset={24} className="text-sm leading-5" maxWidth={320}>
      {(ref) => (
        <SidebarMenuButton isActive={isActive} onClick={onClick} className={className}>
          {icon}
          <span ref={ref} className="min-w-0 flex-1 truncate">
            {label}
          </span>
        </SidebarMenuButton>
      )}
    </OverflowTip>
  );
}

/** activeAnchor 是否落在这棵小节子树内：锚点 index 是章内扁平序号，后代关系只能递归标题树判断 */
function subtreeHasAnchor(chapter: WorkbenchChapter, h: ParsedHeading, anchor: string | null): boolean {
  if (!anchor) return false;
  if (anchor === chapterAnchor(chapter.id, h.index)) return true;
  return h.children.some((kid) => subtreeHasAnchor(chapter, kid, anchor));
}

/** open / locked 是标题自身的 UI 状态：key 只用稳定标题身份，不能用会随重排变化的 index 锚点序号。 */
function HeadingNode({
  h,
  index,
  chapter,
  activeAnchor,
  onOpenSection,
}: {
  h: ParsedHeading;
  index: number;
  chapter: WorkbenchChapter;
  /** 当前滚动位置所在小节的锚点 */
  activeAnchor: string | null;
  onOpenSection: (c: WorkbenchChapter, anchor: string) => void;
}) {
  const [open, setOpen] = useState(true);
  const [locked, setLocked] = useState(false);
  // 激活小节在本节子树内且本节收起 → 指示回落到本节（子节收起 → 父节承接）；展开时由激活的后代行承接
  const active =
    activeAnchor === chapterAnchor(chapter.id, h.index) ||
    (!!activeAnchor && !open && subtreeHasAnchor(chapter, h, activeAnchor));
  return (
    <Collapsible open={open} onOpenChange={setOpen}>
      <SidebarMenuSubItem style={{ "--stagger": index } as CSSProperties}>
        <div className="flex items-center">
          <SidebarMenuSubButton
            size="sm"
            isActive={active}
            render={<button type="button" />}
            onClick={() => onOpenSection(chapter, chapterAnchor(chapter.id, h.index))}
            className={cn(
              "min-w-0 flex-1 truncate text-left text-xs text-[#737373] data-active:font-medium data-active:text-[#171717]",
              h.level > 3 && "text-[11.5px] text-[#8a8a8a]",
            )}
          >
            <span className="min-w-0 flex-1 truncate">{h.text}</span>
          </SidebarMenuSubButton>
          {h.children.length ? (
            <CollapsibleTrigger
              render={
                <button
                  type="button"
                  aria-label={open ? "收起小节" : "展开小节"}
                  onClick={() => setLocked(true)}
                  onPointerEnter={() => setLocked(false)}
                  onPointerLeave={() => setLocked(false)}
                  className="group/toggle mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-[#a3a3a3] transition-colors hover:text-[#525252]"
                />
              }
            >
              <ChevronRight className={cn("size-3.5", toggleChevron(open, locked))} />
            </CollapsibleTrigger>
          ) : null}
        </div>
        {h.children.length ? (
          <CollapsibleContent>
            <SidebarMenuSub>
              {h.children.map((kid, i) => (
                <HeadingNode
                  key={kid.key}
                  h={kid}
                  index={i}
                  chapter={chapter}
                  activeAnchor={activeAnchor}
                  onOpenSection={onOpenSection}
                />
              ))}
            </SidebarMenuSub>
          </CollapsibleContent>
        ) : null}
      </SidebarMenuSubItem>
    </Collapsible>
  );
}

export function RailLeft({
  course,
  chapters,
  courseware,
  active,
  activeChapterId,
  activeAnchor,
  nav,
  uploading,
  threads,
  activeThreadId,
  versionCount,
  onNav,
  onCollapse,
  onEdit,
  editDisabled,
  onOpenChapter,
  onOpenSection,
  onOpenQuiz,
  quizSub,
  onOpenFile,
  onUploadPick,
  onOpenManage,
  onNewThread,
  onOpenThread,
  onDeleteThread,
  onOpenGraph,
  uploadInputRef,
  hideVersionGraph = false,
  memoryKey,
}: {
  course: { id: number; name: string };
  chapters: WorkbenchChapter[];
  courseware: WorkbenchFile[];
  active: CourseTab | null;
  /** 当前阅读章；正文连续滚动时由滚动位置同步，不控制右栏对话 */
  activeChapterId: number | null;
  /** 当前可见小节的锚点；只影响左栏高亮 */
  activeAnchor: string | null;
  nav: NavState;
  uploading: boolean;
  /** 历史对话：课程全部线程 + 当前活跃线程 id */
  threads: CourseThread[];
  activeThreadId: number | null;
  /** 版本图谱：课程版本数（一门课一条链） */
  versionCount: number;
  onNav: (next: NavState) => void;
  onCollapse: () => void;
  /** 编辑入口：常驻显示；编辑 / 预览态置灰并禁用点击 */
  onEdit: () => void;
  editDisabled: boolean;
  onOpenChapter: (c: WorkbenchChapter) => void;
  onOpenSection: (c: WorkbenchChapter, anchorId: string) => void;
  onOpenQuiz: (sub: QuizSub) => void;
  /** 题集单标签的当前段（左栏高亮跟它走；演示页不传时退回标签 refId） */
  quizSub?: QuizSub;
  onOpenFile: (f: WorkbenchFile) => void;
  onUploadPick: (files: File[]) => void;
  /** 打开/聚焦课件管理标签 */
  onOpenManage: () => void;
  onNewThread: () => void;
  onOpenThread: (t: CourseThread) => void;
  onDeleteThread: (t: CourseThread) => void;
  onOpenGraph: () => void;
  uploadInputRef: React.RefObject<HTMLInputElement | null>;
  /** 不在左栏显示版本图谱入口（演示页的图谱另有独立展示） */
  hideVersionGraph?: boolean;
  /** 左栏导航列表的纵向滚动位置 */
  memoryKey?: string;
}) {
  const scrollRef = useScrollMemory(memoryKey ?? null, true);
  const headingsByChapter = useMemo(() => {
    const map = new Map<number, ReturnType<typeof parseHeadings>>();
    for (const c of chapters) map.set(c.id, parseHeadings(c.content));
    return map;
  }, [chapters]);

  // 点击后锁住本次悬停的方向预览，指针离开再解锁；否则展开/收起后会被 hover 立刻转回去
  const [lockedToggle, setLockedToggle] = useState<number | null>(null);

  const setChapterOpen = (id: number, open: boolean) =>
    onNav({
      ...nav,
      expanded: open
        ? nav.expanded.includes(id)
          ? nav.expanded
          : [...nav.expanded, id]
        : nav.expanded.filter((x) => x !== id),
    });

  const editButton = (
    <button
      type="button"
      aria-label="编辑正文"
      onClick={onEdit}
      disabled={editDisabled}
      className={cn(
        "flex shrink-0 items-center justify-center transition-colors",
        "size-8 rounded-lg",
        editDisabled
          ? "cursor-not-allowed text-[#c4c4c4]"
          : "cursor-pointer text-[#737373] hover:bg-sidebar-accent hover:text-[#404040]",
      )}
    >
      <Pencil className="size-3.5" />
    </button>
  );

  const uploadButton = (
    <button
      type="button"
      aria-label="上传课件"
      onClick={() => uploadInputRef.current?.click()}
      className={cn(
        "flex shrink-0 items-center justify-center text-[#737373] transition-colors hover:bg-sidebar-accent hover:text-[#404040]",
        "size-8 rounded-lg",
        uploading && "pointer-events-none",
      )}
    >
      {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />}
    </button>
  );

  const manageButton = (
    <button
      type="button"
      aria-label="课件管理"
      onClick={onOpenManage}
      className={cn(
        "flex shrink-0 items-center justify-center text-[#737373] transition-colors hover:bg-sidebar-accent hover:text-[#404040]",
        "size-8 rounded-lg",
      )}
    >
      <Settings className="size-3.5" />
    </button>
  );

  return (
    <aside className="flex h-full w-full flex-col bg-sidebar">
      {/* 侧栏头：课程标识 + 标题 + 收起 */}
      <header className="shrink-0 border-b-[1.5px] border-b-neutral-300 px-3.5 pb-3.5 pt-3.5">
        <div className="flex items-center gap-2">
          <IconBooks className="size-5 shrink-0 text-[#404040]" />
          <h2 className="line-clamp-2 min-w-0 flex-1 text-[15px] font-semibold leading-[22px] tracking-[-0.01em] text-[#171717]">
            {course.name}
          </h2>
          <button
            type="button"
            aria-label="收起"
            onClick={onCollapse}
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-sidebar-foreground/40 transition-colors duration-300 hover:bg-sidebar-accent hover:text-sidebar-foreground"
          >
            <PanelLeftClose className="h-4 w-4" />
          </button>
        </div>
      </header>

      <div ref={scrollRef} className="scrollbar-hide min-h-0 flex-1 overflow-y-auto pb-3">
        {/* 章节：组级折叠；章行展开 ### 小节 */}
        <SidebarGroup className="pt-3">
          <Collapsible open={nav.chaptersOpen} onOpenChange={(open) => onNav({ ...nav, chaptersOpen: open })}>
            <div className="flex items-center gap-1">
              <CollapsibleTrigger
                render={
                  <SidebarGroupLabel
                    render={<button type="button" />}
                    className={cn(groupLabel, groupTrigger, "min-w-0 flex-1")}
                  />
                }
              >
                <BookOpen />
                <span>章节</span>
                {/* 折叠标记：只折叠时显形；常驻占位不引起展开/折叠跳动 */}
                <ChevronRight
                  className={cn(
                    "text-[#a3a3a3] transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                    nav.chaptersOpen ? "opacity-0" : "opacity-100",
                  )}
                />
              </CollapsibleTrigger>
              <Tip label="编辑">{editButton}</Tip>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu className="mt-0.5 gap-0.5">
                  {chapters.map((c, i) => {
                    const headingActive = !!activeAnchor && activeAnchor.startsWith(`${chapterAnchorPrefix(c.id)}-h`);
                    const expanded = nav.expanded.includes(c.id);
                    // 「当前正文所在」指示常驻（与当前标签无关，切课件/题集不消失）：本章展开且小节激活时让位给小节行；
                    // 本章收起时小节不可见，指示回落到章行（子节收起 → 父节承接）
                    const on = activeChapterId === c.id && (!headingActive || !expanded);
                    const headings = headingsByChapter.get(c.id) ?? [];
                    return (
                      <SidebarMenuItem key={c.id} style={{ "--stagger": i } as CSSProperties}>
                        <TruncatedRow
                          label={c.title}
                          isActive={on}
                          onClick={() => onOpenChapter(c)}
                          className={cn(rowText, headings.length && "pr-8")}
                        />
                        {headings.length ? (
                          <Collapsible open={expanded} onOpenChange={(open) => setChapterOpen(c.id, open)}>
                            <CollapsibleTrigger
                              render={
                                <SidebarMenuAction
                                  aria-label={expanded ? "收起小节" : "展开小节"}
                                  onClick={() => setLockedToggle(c.id)}
                                  onPointerEnter={() => setLockedToggle(null)}
                                  onPointerLeave={() => setLockedToggle(null)}
                                  className="group/toggle top-0.5 right-1 size-7 text-[#a3a3a3] hover:bg-transparent hover:text-[#525252]"
                                />
                              }
                            >
                              <ChevronRight className={toggleChevron(expanded, lockedToggle === c.id)} />
                            </CollapsibleTrigger>
                            <CollapsibleContent>
                              <SidebarMenuSub className="ml-4 mr-[21px] px-0.5 [--guide-left:-4.16px]">
                                {headings.map((h, i) => (
                                  <HeadingNode
                                    key={h.key}
                                    h={h}
                                    index={i}
                                    chapter={c}
                                    activeAnchor={activeAnchor}
                                    onOpenSection={onOpenSection}
                                  />
                                ))}
                              </SidebarMenuSub>
                            </CollapsibleContent>
                          </Collapsible>
                        ) : null}
                      </SidebarMenuItem>
                    );
                  })}
                  {chapters.length === 0 ? (
                    <p className="px-2 py-1.5 text-[12px] text-[#a3a3a3]">
                      还没有章节，请根据课件生成
                    </p>
                  ) : null}
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
        </SidebarGroup>

        {/* 题集：纵向菜单 */}
        <SidebarGroup className="mt-3 border-t border-sidebar-border">
          <SidebarGroupLabel className={groupLabel}>
            <ListChecks />
            <span>题集</span>
          </SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu className="mt-0.5 grid grid-cols-3 gap-1">
              {QUIZ_ROWS.map(({ sub, label, icon }) => {
                const on = active?.kind === "quiz" && (quizSub ?? active.refId) === sub;
                const Icon = icon;
                return (
                  <SidebarMenuItem key={sub}>
                    <SidebarMenuButton
                      isActive={on}
                      onClick={() => onOpenQuiz(sub)}
                      className={cn("h-8 justify-center gap-1 px-1 text-[12px]", rowText)}
                    >
                      <Icon className={quizIconColor[sub]} />
                      <span>{label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                );
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>

        {/* 课件：组级折叠，上传在组头右侧 */}
        <SidebarGroup className="mt-3 border-t border-sidebar-border">
          <Collapsible open={nav.coursewareOpen} onOpenChange={(open) => onNav({ ...nav, coursewareOpen: open })}>
            <div className="flex items-center gap-1">
              <CollapsibleTrigger
                render={
                  <SidebarGroupLabel
                    render={<button type="button" />}
                    className={cn(groupLabel, groupTrigger, "min-w-0 flex-1")}
                  />
                }
              >
                <FolderOpen />
                <span>课件</span>
                <ChevronRight
                  className={cn(
                    "text-[#a3a3a3] transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                    nav.coursewareOpen ? "opacity-0" : "opacity-100",
                  )}
                />
              </CollapsibleTrigger>
              <Tip label="上传">{uploadButton}</Tip>
              <Tip label="设置">{manageButton}</Tip>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu className="mt-0.5 gap-0.5">
                  {courseware.map((f, i) => {
                    const on = active?.kind === "file" && active.refId === f.id;
                    return (
                      <SidebarMenuItem key={f.id} style={{ "--stagger": i } as CSSProperties}>
                        <TruncatedRow
                          label={f.name}
                          icon={
                            <FileTypeIcon ext={f.ext} size={15} className={rowIconFile} />
                          }
                          isActive={on}
                          onClick={() => onOpenFile(f)}
                          className={rowText}
                        />
                      </SidebarMenuItem>
                    );
                  })}
                  {courseware.length === 0 ? (
                    <p className="px-2 py-1.5 text-[12px] text-[#a3a3a3]">还没有课件，请上传</p>
                  ) : null}
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
          <input
            ref={uploadInputRef}
            type="file"
            accept={COURSEWARE_ACCEPT}
            multiple
            className="hidden"
            onChange={(e) => onUploadPick(Array.from(e.target.files ?? []))}
          />
        </SidebarGroup>

        {/* 历史对话：一章多条对话（writer 会话同构，AI 文书「新开对话」同语义）；组级折叠，行悬停出删除 */}
        <SidebarGroup className="mt-3 border-t border-sidebar-border">
          <Collapsible open={nav.threadsOpen} onOpenChange={(open) => onNav({ ...nav, threadsOpen: open })}>
            <div className="flex items-center gap-1">
              <CollapsibleTrigger
                render={
                  <SidebarGroupLabel
                    render={<button type="button" />}
                    className={cn(groupLabel, groupTrigger, "min-w-0 flex-1")}
                  />
                }
              >
                <MessageSquare />
                <span>历史对话</span>
                {/* 折叠标记：只折叠时显形；常驻占位不引起展开/折叠跳动 */}
                <ChevronRight
                  className={cn(
                    "text-[#a3a3a3] transition-opacity duration-200 ease-[cubic-bezier(0.22,1,0.36,1)]",
                    nav.threadsOpen ? "opacity-0" : "opacity-100",
                  )}
                />
              </CollapsibleTrigger>
              <button
                type="button"
                aria-label="新开对话"
                onClick={onNewThread}
                className="flex size-6 shrink-0 items-center justify-center rounded-md text-[#737373] transition-colors hover:bg-sidebar-accent hover:text-[#404040]"
              >
                <IconNewChat className="size-4" />
              </button>
            </div>
            <CollapsibleContent>
              <SidebarGroupContent>
                <SidebarMenu className="mt-0.5 gap-0.5">
                  {threads.map((t, i) => (
                    <SidebarMenuItem key={t.id} className="group/thread" style={{ "--stagger": i } as CSSProperties}>
                      <div className="flex items-center">
                        <OverflowTip
                          label={t.title}
                          side="right"
                          sideOffset={24}
                          className="text-sm leading-5"
                          maxWidth={320}
                        >
                          {(ref) => (
                            <SidebarMenuButton
                              isActive={activeThreadId === t.id}
                              onClick={() => onOpenThread(t)}
                              className={cn(rowText, "min-w-0 flex-1")}
                            >
                              <MessageSquare className={rowIcon} />
                              <span ref={ref} className="min-w-0 flex-1 truncate">
                                {t.title}
                              </span>
                              {t.rounds > 0 ? (
                                <span className="shrink-0 text-[10px] tabular-nums text-[#a3a3a3]">{t.rounds} 轮</span>
                              ) : null}
                            </SidebarMenuButton>
                          )}
                        </OverflowTip>
                        <button
                          type="button"
                          aria-label="删除对话"
                          onClick={() => onDeleteThread(t)}
                          className="mr-1 flex size-6 shrink-0 items-center justify-center rounded-md text-[#a3a3a3] opacity-0 transition-opacity hover:bg-sidebar-accent hover:text-neutral-700 group-hover/thread:opacity-100"
                        >
                          <Trash2 className="size-3.5" />
                        </button>
                      </div>
                    </SidebarMenuItem>
                  ))}
                  {threads.length === 0 ? <p className="px-2 py-1.5 text-[12px] text-[#a3a3a3]">还没有对话</p> : null}
                </SidebarMenu>
              </SidebarGroupContent>
            </CollapsibleContent>
          </Collapsible>
        </SidebarGroup>
      </div>

      {/* 版本图谱：仿 AI 文书钉在左栏底部（固定不随列表滚动，常驻；0 版本点开是空图谱占位）；结构与样式逐类对齐 writer 会话侧栏入口（含右侧 4px 让位） */}
      {!hideVersionGraph ? (
        <div className="shrink-0 pr-1">
          <div aria-hidden className="mt-2 border-t-[1.5px] border-t-neutral-300" />
          <button
            type="button"
            onClick={onOpenGraph}
            className="flex h-10 w-full items-center gap-2 rounded-lg px-1 text-left transition-colors hover:bg-neutral-100/70"
          >
            <GitBranch size={15} className="shrink-0 text-neutral-500" />
            <span className="text-[14px] font-semibold text-content-emphasis">版本图谱（{versionCount}）</span>
          </button>
        </div>
      ) : null}
    </aside>
  );
}

/** 左栏收起态：48px 窄条，整条可点展开（对齐 AI 文书 CollapsedRail 的浮层卡质感：悬停底色 + 竖排标签） */
export function RailCollapsed({ onExpand }: { onExpand: () => void }) {
  return (
    <Tip label="展开侧栏">
      <button
        onClick={onExpand}
        aria-label="展开侧栏"
        className="group flex h-full w-full flex-col items-center gap-2.5 py-2 transition-colors hover:bg-neutral-100"
      >
        <span className="flex size-9 items-center justify-center rounded-xl bg-white text-neutral-400 shadow-[0_0_1px_0_rgba(0,0,0,0.2),0_2px_8px_0_rgba(0,0,0,0.06)] transition-colors group-hover:text-neutral-600">
          <PanelLeftOpen size={16} />
        </span>
        <span
          className="flex flex-1 items-center gap-2 text-[11px] text-neutral-400 transition-colors group-hover:text-neutral-600"
          style={{ writingMode: "vertical-rl", letterSpacing: 4 }}
        >
          课程导航
        </span>
      </button>
    </Tip>
  );
}
