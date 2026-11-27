"use client";

import { Tip } from "@/components/ui/tooltip";
import { ArrowDown, PanelRightClose, Pencil } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { BorderBeam } from "border-beam";
import { ThinkingOrb } from "thinking-orbs";
import {
  Composer,
  IMAGE_EXTS,
  assetUrl,
  type ComposerAttachment,
  type ComposerHandle,
  type ComposerImage,
  type SessionChip,
} from "@/components/chat/composer";
import { AttDocCard, AttImageThumb } from "@/components/chat/att-cards";
import { MaterialPicker } from "@/components/material-picker";
import { FilePreview, type Preview } from "@/components/preview/file-preview";
import { GhostAvatar } from "@/features/courses/chat/ghost-avatar";
import { GateCard } from "@/features/courses/chat/gate-card";
import { ChapterResultDiff } from "@/features/courses/chat/result-diff";
import type { CourseChatMsg } from "@/features/courses/chat/use-course-chat";
import { MarkdownView, type FigureMap } from "@/features/courses/md-view";
import { COURSEWARE_ACCEPT, type WorkbenchFile } from "@/features/courses/workbench/tabs";
import { AskPendingForm } from "@/components/chat/ask-form";
import { AskRecord } from "@/components/chat/ask-record";
import { EventLine } from "@/components/chat/event-line";
import { ExecList } from "@/components/chat/exec-list";
import { Sparkles } from "lucide-react";
import { DEMO_BTN_SAND } from "@/features/courses/quiz/ui/styles";
import { ThoughtBlock } from "@/components/chat/thought-block";
import { useChatScroll } from "@/hooks/use-chat-scroll";
import { type ExecEntry, type ParkedState, type QuoteSelection, type ThoughtSeg } from "@/lib/ai/agent/types";

/** 思考分段：新数据 thoughtSegs；旧数据 thought 单字段折算成单段（ZCode：思考按消息内出现顺序渲染成独立块） */
const thoughtSegsOf = (m: CourseChatMsg): ThoughtSeg[] =>
  m.thoughtSegs ?? (m.thought ? [{ text: m.thought, ms: m.thoughtMs }] : []);
const segSecs = (s: ThoughtSeg) => (s.ms ? Math.max(1, Math.ceil(s.ms / 1000)) : null);

/**
 * 右栏独立对话（writer 对话同构）：思考流 / 执行记录 / 问答卡 / 系统事件行 / 停止 /
 * ask_user 待答与编辑态门禁占输入框槽位 / 滚动位置与输入草稿按线程记忆 / 编辑重发（只允许最后一条用户消息）。
 * 每轮回答以该轮快照的章节资料为主要依据（Markdown + LaTeX 渲染）；AI 改章节时左侧正文同步直播写入。
 */
export function ChatPane({
  messages,
  streaming,
  streamPhase,
  liveThought,
  liveThoughtSegs,
  liveExec,
  liveText,
  parked,
  pendingAction,
  canSend,
  runHere,
  scrollKey,
  draftKey,
  figureMap,
  courseware,
  uploading,
  onUploadPick,
  selections,
  onRemoveSelection,
  onClearSelections,
  onSend,
  onResumeAsk,
  onGateConfirm,
  onGateStop,
  onStop,
  onEditRerun,
  onCollapse,
  sessionChips,
  onRemoveSessionChip,
  onOpenSessionChip,
  onOpenQuiz,
}: {
  messages: CourseChatMsg[];
  streaming: boolean;
  streamPhase: "thinking" | "writing" | null;
  liveThought: string;
  /** 流式中已完成的思考分段（续跑时为挂起轮的既有段） */
  liveThoughtSegs: ThoughtSeg[];
  /** 流式中本轮执行记录的实时列表 */
  liveExec: ExecEntry[];
  /** 流式中的对话区说明文本 */
  liveText: string;
  /** 挂起：ask_user 待答 / 编辑态门禁（占输入框槽位） */
  parked: ParkedState | null;
  pendingAction: string;
  canSend: boolean;
  /** 本轮运行是否绑定当前显示的线程（流式槽位只在该线程渲染） */
  runHere: boolean;
  /** 滚动位置记忆的 key（= 独立线程 id） */
  scrollKey: string;
  /** 输入草稿的独立 key；切线程时输入框随之重挂载 */
  draftKey: string;
  figureMap: FigureMap;
  /** 本课程上传的课件（输入框附件弹层列这些，选中插成指令芯片） */
  courseware: WorkbenchFile[];
  /** 课件上传中（附件菜单「上传本地文件」行禁用 + 转圈） */
  uploading: boolean;
  /** 附件菜单「上传本地文件」：走课程课件上传通道（PDF/PPTX） */
  onUploadPick: (files: File[]) => void;
  /** 划选摘录引用（writer composer 同款）：随下一条指令完整注入，发送后自动清空 */
  selections: QuoteSelection[];
  onRemoveSelection: (id: string) => void;
  onClearSelections: () => void;
  onSend: (text: string, quote: string | null, attachments: ComposerAttachment[], images?: ComposerImage[]) => void;
  /** 挂起询问作答：逐题答案作为 ask_user 工具结果续跑同一回合 */
  onResumeAsk: (answers: { question: string; answer: string }[]) => void;
  /** 门禁确认：保存并退出编辑模式后 AI 才继续写入 */
  onGateConfirm: () => void;
  /** 门禁放弃：清挂起快照与挂起态 */
  onGateStop: () => void;
  /** 终止本轮生成（流式中发送按钮变停止方块） */
  onStop: () => void;
  /** 编辑重发：剔除该轮（含章节回退）按新文本重新生成；extra = 回填卡组装出的附件载荷（prevKeys/attachments/images） */
  onEditRerun: (
    fromId: number,
    text: string,
    extra?: { prevKeys?: string[]; attachments?: ComposerAttachment[]; images?: ComposerImage[] },
  ) => void;
  onCollapse: () => void;
  /** 会话附件常驻栏（跨轮可见的存留条目，随线程数据下发） */
  sessionChips?: SessionChip[];
  /** 附件栏 × 强制摘除 */
  onRemoveSessionChip?: (key: string) => void;
  /** 点 chip 预览的分派 */
  onOpenSessionChip?: (chip: SessionChip) => Preview | null | Promise<Preview | null>;
  /** 对话出题结果卡的「去练习」：打开题集练习段并定位到新加入的题 */
  onOpenQuiz?: (added: { questionIds: number[]; chapterId: number }) => void;
}) {
  const [draft, setDraft] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  // 气泡贴图点开的预览（与 composer 卡片同款文件预览弹窗）
  const [bubbleImg, setBubbleImg] = useState<Preview | null>(null);
  /** 气泡里的附件 chip 点开预览：复用会话附件栏的分派（onOpenSessionChip 由调用方按 scope 提供） */
  const openBubbleAtt = async (chip: SessionChip) => {
    if (!onOpenSessionChip) return;
    const p = await onOpenSessionChip(chip);
    if (p) setBubbleImg(p);
  };
  const composerRef = useRef<ComposerHandle>(null);
  // 课件选件映射成材料选件行（分类归「课件」一组）；空课件库由弹层空态说明
  const coursewareFiles = useMemo(
    () => courseware.map((f) => ({ id: f.id, name: f.name, ext: f.ext, size: f.size, category: "课件" })),
    [courseware],
  );
  // 引用注入（writer composer 同款）：摘录 + 捕获时的就近窗口（±90 字），发送后清空
  const formatQuote = (list: QuoteSelection[]) => {
    if (!list.length) return null;
    const lines = list.map((s) =>
      s.context ? `- 摘录：“${s.text}”\n  附近内容：…${s.context}…` : `- 摘录：“${s.text}”`,
    );
    return ["用户从工作台划选的摘录：", ...lines].join("\n");
  };
  const coursewareMenu = (
    <MaterialPicker
      files={coursewareFiles}
      onPick={(f) =>
        composerRef.current?.insertCard(
          IMAGE_EXTS.has(f.ext)
            ? { id: f.id, name: f.name, ext: f.ext, size: f.size, url: `/api/learn/files/${f.id}`, key: `m${f.id}` }
            : {
                id: f.id,
                name: f.name,
                ext: f.ext,
                size: f.size,
                url: `/api/learn/files/${f.id}`,
                key: `m${f.id}`,
                extract: { kind: "id", source: "courseware", id: f.id },
              },
        )
      }
      placeholder="搜索课件…"
      emptyText="这门课还没有上传课件"
      upload={{ onPick: (files) => onUploadPick(files), accept: COURSEWARE_ACCEPT, uploading }}
    />
  );
  const { listRef, contentRef, jumpable, onScroll, jumpToBottom } = useChatScroll({
    scrollKey,
    active: messages.length > 0 || (streaming && runHere) || !!parked,
  });
  // 只允许编辑最后一条用户消息（ZCode 语义）：保存 = 剔除该轮（含章节回退）并按新文本重发
  const lastUserId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return messages[i].id;
    return null;
  }, [messages]);

  function relaySend(
    instruction: string,
    attachments: ComposerAttachment[],
    quote: string | null,
    images: ComposerImage[],
  ) {
    if (streaming || parked || !canSend) return;
    onSend(instruction, quote, attachments, images);
  }

  return (
    <div className="flex h-full flex-col">
      {/* 头：幽灵徽标 + 收起（镜像左栏的收起/展开） */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-neutral-150 pl-2.5 pr-1.5">
        <GhostAvatar size={28} />
        <button
          type="button"
          aria-label="收起对话"
          onClick={onCollapse}
          className="flex size-7 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-700"
        >
          <PanelRightClose className="h-4 w-4" />
        </button>
      </div>

      {/* 消息流：writer 排版规格——正文 14px、消息间距 20px；滚动记忆与回底按钮同机制 */}
      <div
        ref={listRef}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-y-auto px-3 pb-4 pt-5 [scrollbar-gutter:stable] [overflow-anchor:none]"
      >
        <div ref={contentRef} className="flex flex-col gap-5">
          {messages.map((m) => {
            const segs = thoughtSegsOf(m);
            return m.role === "system" ? (
              /* 系统事件行只留中止行；AI 改章不再出事件行，改动以助手消息上的产出卡呈现 */
              m.content === "对话已中止" ? (
                <div key={m.id} data-mid={m.id} className="flex min-w-0 flex-col">
                  <EventLine text={m.content} tone="stop" />
                </div>
              ) : null
            ) : m.role === "user" ? (
              <div key={m.id} data-mid={m.id} className="group/user-row relative flex flex-col items-end">
                {editingId === m.id ? (
                  <div className="w-[85%] rounded-xl rounded-tr-xs border border-neutral-200/70 bg-[#e8f3fe] p-3">
                    <textarea
                      autoFocus
                      value={draft}
                      onChange={(e) => setDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Escape") setEditingId(null);
                      }}
                      rows={Math.max(2, draft.split("\n").length)}
                      className="w-full resize-none bg-transparent text-[14px] leading-[1.625] text-[#0c274a] outline-none"
                    />
                    <div className="mt-1.5 flex items-center justify-between gap-2">
                      <span className="text-[11px] text-neutral-400">保存将剔除这轮对话并按新指令重新生成</span>
                      <div className="flex gap-1.5">
                        <button
                          onClick={() => setEditingId(null)}
                          className="rounded-full border border-neutral-200 bg-white px-3 py-1 text-[12px] text-neutral-600 transition-colors hover:bg-neutral-50"
                        >
                          取消
                        </button>
                        <button
                          onClick={() => {
                            const text = draft.trim();
                            setEditingId(null);
                            if (!text || text === m.content) return;
                            // 回填该轮附件卡（引用计数的摘除差集依赖它）：卡按 aKeys 标识重建（不重跑解析，正文用会话快照），
                            // 用户摘掉的卡不再回填 → 服务端对差集 refs--
                            const prev = m.aKeys ?? [];
                            const ref = composerRef.current;
                            if (ref) {
                              for (const ak of prev) {
                                ref.insertCard({
                                  ...(ak.id != null ? { id: ak.id } : {}),
                                  name: ak.name ?? ak.key,
                                  ext: ak.ext ?? "",
                                  key: ak.key,
                                  ...(ak.size != null ? { size: ak.size } : {}),
                                  ...(ak.image && ak.assetPath
                                    ? { assetPath: ak.assetPath, url: assetUrl(ak.assetPath) }
                                    : {}),
                                  ...(!ak.image && ak.id != null ? { url: `/api/learn/files/${ak.id}` } : {}),
                                });
                              }
                              const cards = ref.getCards();
                              const attachments: ComposerAttachment[] = cards
                                .filter((c) => !c.assetPath && !c.failed)
                                .map((c) => ({
                                  ...(c.id != null ? { id: c.id } : {}),
                                  name: c.name,
                                  ext: c.ext,
                                  ...(c.key ? { key: c.key } : {}),
                                  ...(c.text ? { text: c.text } : {}),
                                  ...(c.empty ? { empty: true } : {}),
                                }));
                              const images: ComposerImage[] = cards
                                .filter((c) => c.assetPath && c.key && !c.failed)
                                .map((c) => ({ name: c.name, ext: c.ext, assetPath: c.assetPath!, key: c.key! }));
                              onEditRerun(m.id, text, { prevKeys: prev.map((k) => k.key), attachments, images });
                            } else {
                              onEditRerun(m.id, text);
                            }
                          }}
                          className="rounded-full bg-neutral-900 px-3 py-1 text-[12px] text-white transition-colors hover:bg-neutral-700"
                        >
                          保存并重发
                        </button>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    {/* 本轮带的附件（官网口径：图片缩略图与文档宽卡不进消息气泡，独立排在气泡上方右对齐，间距 10px 同官网） */}
                    {m.images?.length || m.aKeys?.some((k) => !k.image) ? (
                      <div className="mb-1.5 flex max-w-[85%] flex-wrap items-start justify-end gap-2.5">
                        {m.images?.map((src, k) => (
                          <AttImageThumb
                            key={k}
                            src={src}
                            alt="贴图"
                            onClick={() => setBubbleImg({ kind: "image", name: "贴图", src })}
                          />
                        ))}
                        {m.aKeys
                          ?.filter((k) => !k.image)
                          .map((k) => (
                            <AttDocCard
                              key={k.key}
                              name={k.name ?? k.key}
                              ext={k.ext ?? ""}
                              size={k.size}
                              onClick={() =>
                                void openBubbleAtt({
                                  key: k.key,
                                  name: k.name ?? k.key,
                                  ext: k.ext ?? "",
                                  kind: "doc",
                                  ...(k.id != null ? { sourceId: k.id } : {}),
                                })
                              }
                            />
                          ))}
                      </div>
                    ) : null}
                    {/* 气泡随内容伸缩；纯附件轮次无正文不渲染空帽 */}
                    {m.content.trim() ? (
                      <div className="max-w-[85%] whitespace-pre-wrap break-words rounded-xl rounded-tr-xs border border-neutral-200/70 bg-[#e8f3fe] px-4 py-2 text-[14px] leading-[1.625] text-[#0c274a]">
                        {m.content}
                      </div>
                    ) : null}
                  </>
                )}
                {!streaming && !parked && editingId !== m.id && m.id === lastUserId ? (
                  <Tip label="编辑并重发" side="bottom">
                    <button
                      onClick={() => {
                        setEditingId(m.id);
                        setDraft(m.content);
                      }}
                      className="absolute right-0 top-full z-10 mt-0.5 flex size-6 items-center justify-center rounded-md text-neutral-500 opacity-0 transition-opacity hover:bg-black/5 hover:text-neutral-800 focus-within:opacity-100 group-hover/user-row:opacity-100"
                    >
                      <Pencil size={14} />
                    </button>
                  </Tip>
                ) : null}
              </div>
            ) : (
              /* 助手块：ZCode 消息内顺序 = 执行记录 → 思考分段 → 问答记录 → 正文说明 */
              <div key={m.id} data-mid={m.id} className="group flex min-w-0 flex-col">
                {m.exec?.length ? <ExecList entries={m.exec} /> : null}
                {segs.map((s, si) => (
                  <div key={si} className={si ? "mt-1.5" : undefined}>
                    <ThoughtBlock thought={s.text} seconds={segSecs(s)} />
                  </div>
                ))}
                {m.exec?.some((e) => e.kind === "ask") ? (
                  <div className="mt-1.5">
                    <AskRecord entries={m.exec} />
                  </div>
                ) : null}
                {m.content.trim() ? (
                  <div data-quote-source="note" className="mt-2.5 min-w-0 text-[14px] leading-[1.625]">
                    <MarkdownView content={m.content} figureMap={figureMap} />
                  </div>
                ) : null}
                {m.docEdit ? (
                  <div className="mt-1.5">
                    <ChapterResultDiff docEdit={m.docEdit} figureMap={figureMap} />
                  </div>
                ) : null}
                {m.quizAdded ? (
                  <div className="mt-1.5">
                    <QuizAddedCard added={m.quizAdded} onOpen={onOpenQuiz} />
                  </div>
                ) : null}
              </div>
            );
          })}
          {streaming && runHere ? (
            <div className="min-w-0">
              {liveExec.length ? <ExecList entries={liveExec} live /> : null}
              {liveThoughtSegs.map((s, si) => (
                <div key={si} className={si ? "mt-1.5" : undefined}>
                  <ThoughtBlock thought={s.text} seconds={segSecs(s)} />
                </div>
              ))}
              {liveExec.some((e) => e.kind === "ask") ? (
                <div className="mt-1.5">
                  <AskRecord entries={liveExec} />
                </div>
              ) : null}
              {liveThought ? (
                <div
                  className={liveThoughtSegs.length || liveExec.some((e) => e.kind === "ask") ? "mt-1.5" : undefined}
                >
                  <ThoughtBlock thought={liveThought} live={streamPhase === "thinking"} />
                </div>
              ) : null}
              {liveText ? (
                <div data-quote-source="note" className="mt-2.5 min-w-0 text-[14px] leading-[1.625]">
                  <MarkdownView content={liveText} figureMap={figureMap} />
                </div>
              ) : null}
              {!liveExec.length && !liveThoughtSegs.length && !liveThought && !liveText ? (
                <div className="flex items-center gap-1.5 text-[12px] text-neutral-400">
                  <ThinkingOrb state="working" size={20} theme="light" className="shrink-0" aria-hidden="true" />
                  <span className="font-medium">{pendingAction}生成中 · 章节修改会同步写入左侧正文…</span>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      </div>

      {/* 输入 dock：挂起表单/门禁卡占槽位（ZCode 同机制），流式中发送钮变停止方块；内边距对齐 writer 底部列（px-1 pb-2 + 流底 pb-4 = 同 24px 呼吸） */}
      <div className="relative shrink-0 px-1 pb-2 pt-2">
        {jumpable ? (
          <Tip label="滚动到底部">
            <button
              type="button"
              aria-label="滚动到底部"
              onClick={jumpToBottom}
              className="absolute bottom-full left-1/2 z-30 mb-2 flex size-7 -translate-x-1/2 cursor-pointer items-center justify-center rounded-full border border-neutral-200/70 bg-white text-neutral-700 shadow-sm transition-colors hover:bg-neutral-100 hover:text-neutral-900"
            >
              <ArrowDown size={16} />
            </button>
          </Tip>
        ) : null}
        {parked && runHere ? (
          parked.kind === "ask" ? (
            <AskPendingForm questions={parked.questions ?? []} onSubmit={onResumeAsk} />
          ) : (
            <GateCard onConfirm={onGateConfirm} onStop={onGateStop} />
          )
        ) : streaming && runHere ? (
          <BorderBeam size="sm" colorVariant="ice" theme="light">
            <Composer
              key={draftKey}
              ref={composerRef}
              draftKey={draftKey}
              placeholder="向 AI 提问，或让 AI 直接改正文…"
              disabled={!canSend}
              streaming
              onStop={onStop}
              selections={selections}
              onRemoveSelection={onRemoveSelection}
              onClearSelections={onClearSelections}
              formatQuote={formatQuote}
              onSend={relaySend}
              menu={coursewareMenu}
              sessionChips={sessionChips}
              onRemoveSessionChip={onRemoveSessionChip}
              onOpenSessionChip={onOpenSessionChip}
            />
          </BorderBeam>
        ) : (
          <Composer
            key={draftKey}
            ref={composerRef}
            draftKey={draftKey}
            placeholder="向 AI 提问，或让 AI 直接改正文…"
            disabled={!canSend || parked != null}
            selections={selections}
            onRemoveSelection={onRemoveSelection}
            onClearSelections={onClearSelections}
            formatQuote={formatQuote}
            onSend={relaySend}
            menu={coursewareMenu}
            sessionChips={sessionChips}
            onRemoveSessionChip={onRemoveSessionChip}
            onOpenSessionChip={onOpenSessionChip}
          />
        )}
      </div>
      <FilePreview preview={bubbleImg} onClose={() => setBubbleImg(null)} />
    </div>
  );
}

/** 对话出题结果卡：一句话 + 去练习，不贴题目全文。 */
function QuizAddedCard({
  added,
  onOpen,
}: {
  added: { count: number; questionIds: number[]; chapterId: number };
  onOpen?: (added: { questionIds: number[]; chapterId: number }) => void;
}) {
  return (
    <div className="flex items-center gap-3 rounded-xl border-[0.5px] border-[#eadfce] bg-[#faf7f0] px-3.5 py-3">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[10px] bg-[#f1e8d8] text-[#b08850]">
        <Sparkles size={15} />
      </span>
      <p className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-[#3f3324]">AI 加入 {added.count} 题</p>
      <button
        type="button"
        className={DEMO_BTN_SAND}
        onClick={() => onOpen?.({ questionIds: added.questionIds, chapterId: added.chapterId })}
        disabled={!onOpen}
      >
        去练习
      </button>
    </div>
  );
}
