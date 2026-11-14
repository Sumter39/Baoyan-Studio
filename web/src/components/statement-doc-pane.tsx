"use client";

import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Pencil, Save, Send } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FactLock } from "@/components/statement-fact-lock";
import { RichText } from "@/components/rich-text";
import { RichToolbar, useFormatToolbar } from "@/components/rich-toolbar";
import { docPlain, docWords, toDocHtml, trimPartialTag } from "@/lib/doc-html";
import { downloadHtmlAsDocx } from "@/lib/docx-export";
import type { MailPreview, StatementAward, StatementExp } from "@/lib/statement";
import { cn } from "@/lib/utils";


/** 分组勾选框：组名 + 已选计数；固定高度，超出部分走右侧滚动条（不折叠） */

/** 回复场景·往来邮件上下文：展示即将注入给 AI 的最近几封往来（预览只读，生成时服务端带全文） */
function ThreadCard({ mails, advisorName }: { mails: MailPreview[]; advisorName?: string }) {
  return (
    <div className="rounded-xl border border-neutral-200/80 bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)]">
      <div className="flex w-full items-center justify-between px-2.5 pb-1 pt-1.5 text-[11.5px] font-semibold text-neutral-500">
        往来邮件上下文
        <span className="text-[10.5px] font-normal text-neutral-400">{mails.length} 封</span>
      </div>
      <div className="h-40 space-y-1 overflow-y-auto px-1.5 pb-1.5">
        {mails.length === 0 ? (
          <p className="px-1.5 py-2 text-[11px] leading-relaxed text-neutral-400">
            {advisorName ? `与${advisorName}暂无往来邮件，将按回复要点直接撰写` : "先选择目标导师"}
          </p>
        ) : (
          mails.map((m) => (
            <div key={`${m.sentAt}-${m.subject}`} className="rounded-lg px-2 py-1.5 transition-colors hover:bg-neutral-50">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "shrink-0 rounded px-1 py-px text-[10px] font-medium",
                    m.direction === "in" ? "bg-blue-50 text-blue-600" : "bg-neutral-200/70 text-neutral-600",
                  )}
                >
                  {m.direction === "in" ? (advisorName ?? "老师") : "我"}
                </span>
                <span className="shrink-0 text-[10.5px] tabular-nums text-neutral-400">
                  {new Date(m.sentAt).toLocaleString("zh-CN", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
                <span className="min-w-0 truncate text-[12px] text-content-default">{m.subject || "（无主题）"}</span>
              </div>
              <p className="mt-0.5 line-clamp-2 text-[11px] leading-snug text-neutral-500">{m.body.replace(/\s+/g, " ").trim() || "（无正文）"}</p>
            </div>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * 右栏成稿区：操作行 + 参数插槽 + 富文本卡 + 事实锁 + 素材区。
 * docEditing / editBaseRef 状态在编辑器持有（会话切换要联动清编辑态、暂存草稿），这里只渲染与交互。
 */
function CheckBlock({ label, count, children }: { label: string; count: number; children: ReactNode }) {
  return (
    <div className="rounded-xl border border-border-subtle bg-white px-2 py-2">
      <div className="flex items-center justify-between px-1.5 pb-1">
        <span className="text-[11px] text-neutral-400">{label}</span>
        <span className="text-[10px] tabular-nums text-neutral-300">{count}</span>
      </div>
      <div className="max-h-40 overflow-y-auto">{children}</div>
    </div>
  );
}

export function DocPane({
  content,
  setContent,
  streaming,
  docEditing,
  setDocEditing,
  docDirty,
  editBaseRef,
  save,
  onDiscard,
  title,
  sceneLabel,
  isReply,
  advisorId,
  advisorName,
  approved,
  approveNum,
  undoNum,
  factsText,
  useMaterials,
  experiences,
  awards,
  expIds,
  setExpIds,
  awdIds,
  setAwdIds,
  threadMails,
  params,
}: {
  content: string;
  setContent: (v: string) => void;
  streaming: boolean;
  docEditing: boolean;
  setDocEditing: (v: boolean) => void;
  docDirty: boolean;
  editBaseRef: { current: string };
  save: () => Promise<boolean>;
  /** 「不保存」丢弃编辑时清掉该会话的编辑草稿（否则下次进会话被丢弃内容会复活） */
  onDiscard: () => void;
  /** 下载兜底名（场景名） */
  sceneLabel: string;
  /** 标题原文（未手改时为空串），下载名用它 */
  title: string;
  isReply: boolean;
  advisorId: number | null;
  advisorName?: string;
  /** 手动认可的数字（事实锁白名单，随 facts JSON 持久化） */
  approved: string[];
  approveNum: (n: string) => void;
  undoNum: (n: string) => void;
  /** 溯源比对用的事实素材全文（fullFactsText + toolFacts） */
  factsText: string;
  useMaterials: boolean;
  threadMails: MailPreview[];
  /** 勾选的经历/荣誉（写作展示范围） */
  experiences: StatementExp[];
  awards: StatementAward[];
  expIds: number[];
  setExpIds: Dispatch<SetStateAction<number[]>>;
  awdIds: number[];
  setAwdIds: Dispatch<SetStateAction<number[]>>;
  /** 参数行（随场景变化的 StatementParams），由编辑器按场景簇状态渲染 */
  params: ReactNode;
}) {
  const router = useRouter();
  // 编辑态排版工具栏（与邮件撰写栏共用）：execCommand 作用对象 = 正文编辑器
  const docRichRef = useRef<HTMLDivElement | null>(null);
  const { fmt, runCmd } = useFormatToolbar(() => docRichRef.current);
  // 退出编辑但正文有未保存改动 → Word 式询问（保存 / 不保存 / 继续编辑）
  const [confirmExit, setConfirmExit] = useState(false);
  // 流式时正文区贴底
  const docScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = docScrollRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [content, streaming]);

  /** 复制反馈：与对话区同款——图标变勾 1.2s，不弹卡片 */
  const [copied, setCopied] = useState(false);

  /** 复制默认带格式：写 text/html + text/plain 双格式，粘到邮件/Word 都保排版 */
  const copyContent = async () => {
    const html = toDocHtml(content);
    const plain = docPlain(content);
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/html": new Blob([html], { type: "text/html" }),
          "text/plain": new Blob([plain], { type: "text/plain" }),
        }),
      ]);
    } catch {
      // 页面失焦等场景 ClipboardItem 会被拒，退回纯文本；再失败才提示
      try {
        await navigator.clipboard.writeText(plain);
      } catch {
        toast.error("复制失败，请手动选中正文复制");
        return;
      }
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1200);
  };

  /** 下载真 .docx（OOXML，docx 包动态加载）：小四宋体 1.8 倍行距，对齐与字符格式保留 */
  const downloadDoc = () => {
    void downloadHtmlAsDocx(toDocHtml(content), `${title || sceneLabel}.docx`);
  };

  // —— 回复场景：放进对话面板发送框 ——
  const pushToMail = () => {
    if (!advisorId) return;
    sessionStorage.setItem(
      "mail-draft",
      JSON.stringify({
        advisorId,
        subject: title || `Re: 与${advisorName ?? "导师"}的往来`,
        body: docPlain(content),
        html: toDocHtml(content),
      }),
    );
    router.push("/advisors");
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl border-[0.5px] border-black/10 bg-neutral-50 shadow-xs p-2">
      {/* 成稿操作行：与中栏标题行同高，右对齐（ZCode 工具条规范：纯图标 ghost 钮 + tooltip） */}
      <div className="mx-auto flex h-10 w-full max-w-[880px] shrink-0 items-center justify-end gap-1">
        {isReply && advisorId && content.trim() ? (
          <button
            onClick={pushToMail}
            title="转入邮件"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
          >
            <Send size={14} />
          </button>
        ) : null}
        {/* Word 式：默认只读；点编辑进入，有改动保存键才可用，保存后回到只读。
            按钮全部素图标（浅色基调），状态只靠图标深浅表达，不用常驻底色/深色块 */}
        {docEditing ? (
          <button
            onClick={() => {
              void (async () => {
                if (await save()) {
                  setDocEditing(false);
                  editBaseRef.current = content;
                }
              })();
            }}
            disabled={!docDirty}
            title="保存"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-700 transition-colors hover:bg-black/5 disabled:cursor-default disabled:text-neutral-300"
          >
            <Save size={18} />
          </button>
        ) : null}
        <button
          onClick={() => {
            if (docEditing) {
              // 再点编辑 = 退出：有未保存改动先询问（保存/不保存/继续编辑），干净则直接退出
              if (docDirty) setConfirmExit(true);
              else {
                setDocEditing(false);
                editBaseRef.current = content;
              }
            } else {
              editBaseRef.current = content;
              setDocEditing(true);
              // 首次进入编辑提示退出方式：同一枚铅笔兼任退出
              if (!localStorage.getItem("statement-edit-hint")) {
                toast("再点一次铅笔可退出编辑", { duration: 3000 });
                localStorage.setItem("statement-edit-hint", "1");
              }
            }
          }}
          disabled={streaming || (!docEditing && !content.trim())}
          title={docEditing ? "完成" : "编辑"}
          className={cn(
            "flex h-7 w-7 items-center justify-center rounded-md transition-colors hover:bg-black/5 disabled:cursor-default disabled:text-neutral-300",
            docEditing ? "text-neutral-900" : "text-neutral-500 hover:text-neutral-800",
          )}
        >
          <Pencil
            key={docEditing ? 1 : 0}
            size={docEditing ? 18 : 14}
            strokeWidth={docEditing ? 2.4 : 2}
            className="pencil-pop"
          />
        </button>
          <button
            onClick={() => void copyContent()}
            disabled={!content.trim()}
            title="复制"
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
        <button
          onClick={downloadDoc}
          disabled={!content.trim()}
          title="下载"
          className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
        >
          <Download size={14} />
        </button>
      </div>

      {/* 参数行：随场景变化 */}
      {params}

      {/* 编辑器：contenteditable 富文本（正文以受约束的 HTML 片段存储），流式期间只读实时渲染。
          卡内上下各留一条固定带：顶带=编辑态排版工具栏（QQ 邮箱式，正文从带下方开始滚动），
          底带=右下角实时字数——正文只在中部滚动，任何滚动位置都不进入上下带。
          contenteditable 的内容高度不参与 flex 计算，右栏不会被长文撑破 */}
      <div
        data-quote-source="doc"
        className={cn(
          "relative mx-auto mt-2 min-h-0 w-full max-w-[880px] flex-1 overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors",
          // 编辑态换 overflow-visible：雾溪光带画在边框外侧，hidden 会把整圈裁掉（reduced-motion 时退化为静态蓝边）
          docEditing
            ? "editing-fx overflow-visible border-transparent shadow-[0_0_0_1px_rgba(125,211,252,0.3),0_1px_2px_rgba(0,0,0,0.03),0_0_12px_2px_rgba(103,232,249,0.22)]"
            : "border-neutral-200/80",
        )}
      >
        {docEditing && !streaming ? (
          <div className="absolute inset-x-0 top-0 flex h-9 shrink-0 items-center justify-center border-b border-neutral-100">
            <RichToolbar onCmd={runCmd} active={fmt} />
          </div>
        ) : null}
        <RichText
          scrollRef={(el) => (docScrollRef.current = el)}
          editorRef={(el) => (docRichRef.current = el)}
          value={streaming ? toDocHtml(trimPartialTag(content)) + "▍" : toDocHtml(content)}
          onChange={setContent}
          disabled={!docEditing || streaming}
          placeholder={streaming ? "" : "点右上「编辑」后可修改正文；生成与修改结果会自动出现在这里"}
          style={{ fontFamily: "'Noto Serif SC', 'Songti SC', 'SimSun', serif" }}
          className={cn(
            "absolute inset-x-0 top-9 bottom-7 overflow-y-auto px-7 pb-3 text-[15px] leading-[1.8] tracking-[0.02em] text-content-default [&_blockquote]:my-2 [&_blockquote]:border-l-2 [&_blockquote]:border-neutral-200 [&_blockquote]:pl-3 [&_li]:my-0.5 [&_p]:my-[0.4em]",
          )}
        />
        {/* 右下角实时字数 */}
        {content.trim() ? (
          <span className="pointer-events-none absolute right-4 bottom-2 select-none text-[11px] tabular-nums text-neutral-400">
            {docWords(content)} 字
          </span>
        ) : null}
      </div>

      {/* 事实锁：提示行 + 管理弹窗（确认/撤销只在弹窗内生效） */}
      {content.trim() ? (
        <FactLock body={docPlain(content)} factsText={factsText} approved={approved} onApprove={approveNum} onUndo={undoNum} />
      ) : null}

      {/* 下区：随场景分流的素材区（回复=往来邮件，其余=经历/荣誉勾选）+ 动作行 */}
      <div className="mx-auto mt-2 w-full max-w-[880px] shrink-0">
        {useMaterials ? (
          <>
            <div className="grid grid-cols-2 gap-2.5">
              <CheckBlock label="经历素材" count={expIds.length}>
                {experiences.map((e) => {
                  const on = expIds.includes(e.id);
                  return (
                    <label key={e.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1.5 text-[12px] hover:bg-neutral-50">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setExpIds((p) => (on ? p.filter((x) => x !== e.id) : [...p, e.id]))}
                        className="mt-0.5 size-3.5 shrink-0 accent-neutral-900"
                      />
                      <span className="min-w-0 flex-1 leading-snug">{e.title}</span>
                    </label>
                  );
                })}
              </CheckBlock>
              <CheckBlock label="荣誉奖项" count={awdIds.length}>
                {awards.map((a) => {
                  const on = awdIds.includes(a.id);
                  return (
                    <label key={a.id} className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1.5 text-[12px] hover:bg-neutral-50">
                      <input
                        type="checkbox"
                        checked={on}
                        onChange={() => setAwdIds((p) => (on ? p.filter((x) => x !== a.id) : [...p, a.id]))}
                        className="mt-0.5 size-3.5 shrink-0 accent-neutral-900"
                      />
                      <span className="min-w-0 flex-1 leading-snug">{a.content}</span>
                    </label>
                  );
                })}
              </CheckBlock>
            </div>
          </>
        ) : (
          <ThreadCard mails={threadMails} advisorName={advisorName} />
        )}
      </div>

      {/* 退出编辑确认：丢弃 = 回到进入编辑时的快照 */}
      <ConfirmDialog
        open={confirmExit}
        tone="neutral"
        title="未保存的修改"
        description="正文有尚未保存的修改，退出编辑将丢弃这些改动。"
        confirmText="保存并退出"
        icon={<Save size={16} />}
        confirmIcon={<Save size={13} />}
        secondaryText="不保存"
        secondaryTone="danger"
        onCancel={() => setConfirmExit(false)}
        onSecondary={() => {
          setContent(editBaseRef.current);
          setDocEditing(false);
          onDiscard();
          toast.error("邮件草稿已丢弃", { duration: 3000 });
          setConfirmExit(false);
        }}
        onConfirm={() => {
          void (async () => {
            if (await save()) {
              setDocEditing(false);
              editBaseRef.current = content;
            }
            setConfirmExit(false);
          })();
        }}
      />
    </section>
  );
}
