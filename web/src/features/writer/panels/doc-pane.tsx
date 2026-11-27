"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useRef, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Pencil, Save, Send } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { FactLock } from "@/features/writer/panels/fact-lock";
import { RichText } from "@/components/richtext";
import { RichToolbar, useFormatToolbar } from "@/components/richtext/toolbar";
import { copyRichDoc, docPlain, docWords, toDocHtml, trimPartialTag } from "@/lib/doc-html";
import { downloadHtmlAsDocx } from "@/features/writer/docx-export";
import { interviewDurationLabel, type MailPreview, type WriterAward, type WriterExp } from "@/lib/writer";
import { AwardDetail, CheckCard, ExpDetail, MailCheckCard } from "@/features/writer/editor/doc-cards";
import { CalibrationCard, InterviewSettingsCard } from "@/features/writer/editor/interview-cards";
import { cn } from "@/lib/utils";

/**
 * 右栏成稿区：操作行 + 参数插槽 + 富文本卡 + 事实锁 + 素材区。
 * docEditing / editBase 状态在编辑器持有（会话切换要联动清编辑态、暂存草稿），这里只渲染与交互。
 */

export function DocPane({
  content,
  setContent,
  streaming,
  docEditing,
  setDocEditing,
  docDirty,
  editBase,
  setEditBase,
  save,
  onDiscard,
  title,
  sceneLabel,
  isReply,
  isInterview,
  duration,
  pickDuration,
  language,
  pickLanguage,
  speed,
  pickSpeed,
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
  mails,
  mailIds,
  onToggleMail,
  params,
}: {
  content: string;
  setContent: (v: string) => void;
  streaming: boolean;
  docEditing: boolean;
  setDocEditing: (v: boolean) => void;
  docDirty: boolean;
  editBase: string;
  setEditBase: (v: string) => void;
  save: () => Promise<boolean>;
  /** 「不保存」丢弃编辑时清掉该会话的编辑草稿（否则下次进会话被丢弃内容会复活） */
  onDiscard: () => void;
  /** 下载兜底名（场景名） */
  sceneLabel: string;
  /** 标题原文（未手改时为空串），下载名用它 */
  title: string;
  isReply: boolean;
  /** 面试场景：荣誉奖项卡位换讲稿设置卡，字数旁给预估时长 */
  isInterview: boolean;
  /** 面试讲稿设置（时长/语言/语速，改动记忆在 editor 侧走 ls） */
  duration: string;
  pickDuration: (v: string) => void;
  language: string;
  pickLanguage: (v: string) => void;
  /** 当前语言的语速（字/词每分钟），篇幅折算与预估时长共用 */
  speed: number;
  pickSpeed: (lang: "中文" | "英文", v: number) => void;
  advisorId: number | null;
  advisorName?: string;
  /** 手动认可的数字（事实锁白名单，随 facts JSON 持久化） */
  approved: string[];
  approveNum: (n: string) => void;
  undoNum: (n: string) => void;
  /** 溯源比对用的事实素材全文（fullFactsText + toolFacts） */
  factsText: string;
  useMaterials: boolean;
  /** 回复场景：该导师全部往来（新 → 旧）、勾选注入的 mailIds 与切换回调 */
  mails: MailPreview[];
  mailIds: number[];
  onToggleMail: (id: number) => void;
  /** 勾选的经历/荣誉（写作展示范围） */
  experiences: WriterExp[];
  awards: WriterAward[];
  expIds: number[];
  setExpIds: Dispatch<SetStateAction<number[]>>;
  awdIds: number[];
  setAwdIds: Dispatch<SetStateAction<number[]>>;
  /** 参数行（随场景变化的 WriterParams），由编辑器按场景簇状态渲染 */
  params: ReactNode;
}) {
  const router = useRouter();
  // 编辑态排版工具栏（与邮件撰写栏共用）：execCommand 作用对象 = 正文编辑器
  const docRichRef = useRef<HTMLDivElement | null>(null);
  const { fmt, runCmd } = useFormatToolbar(() => docRichRef.current);
  // 退出编辑但正文有未保存改动 → Word 式询问（保存 / 不保存 / 继续编辑）
  const [confirmExit, setConfirmExit] = useState(false);
  /** 语速实测进行中：校准面板替换讲稿设置卡卡位 */
  const [calibOn, setCalibOn] = useState(false);
  // 流式时正文区贴底
  const docScrollRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = docScrollRef.current;
    if (el && streaming) el.scrollTop = el.scrollHeight;
  }, [content, streaming]);

  /** 复制反馈：与对话区同款——图标变勾 1.2s，不弹卡片 */
  const [copied, setCopied] = useState(false);

  /** 复制默认带格式：text/html + text/plain 双格式（copyRichDoc），粘到邮件/Word 都保排版 */
  const copyContent = async () => {
    if (await copyRichDoc(content)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1200);
    } else {
      toast.error("复制失败，请手动选中正文复制");
    }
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
    <section className="flex min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto rounded-xl border-[0.5px] border-black/10 bg-neutral-50 shadow-xs p-2">
      {/* 成稿操作行：与中栏标题行同高，右对齐（ZCode 工具条规范：纯图标 ghost 钮 + tooltip） */}
      <div className="mx-auto flex h-10 w-full max-w-[880px] shrink-0 items-center justify-end gap-1">
        {isReply && advisorId && content.trim() ? (
          <Tip label="转入邮件">
            <button
              onClick={pushToMail}
              className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800"
            >
              <Send size={14} />
            </button>
          </Tip>
        ) : null}
        {/* Word 式：默认只读；点编辑进入，有改动保存键才可用，保存后回到只读。
            按钮全部素图标（浅色基调），状态只靠图标深浅表达，不用常驻底色/深色块 */}
        {docEditing ? (
          <Tip label="保存">
            <button
              onClick={() => {
                void (async () => {
                  if (await save()) {
                    setDocEditing(false);
                    setEditBase(content);
                  }
                })();
              }}
              disabled={!docDirty}
              className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-700 transition-colors hover:bg-black/5 disabled:cursor-default disabled:text-neutral-300"
            >
              <Save size={18} />
            </button>
          </Tip>
        ) : null}
        <Tip label={docEditing ? "完成" : "编辑"}>
          <button
            onClick={() => {
              if (docEditing) {
                // 再点编辑 = 退出：有未保存改动先询问（保存/不保存/继续编辑），干净则直接退出
                if (docDirty) setConfirmExit(true);
                else {
                  setDocEditing(false);
                  setEditBase(content);
                }
              } else {
                setEditBase(content);
                setDocEditing(true);
                // 首次进入编辑提示退出方式：同一枚铅笔兼任退出
                if (!localStorage.getItem("statement-edit-hint")) {
                  toast("再点一次铅笔可退出编辑", { duration: 3000 });
                  localStorage.setItem("statement-edit-hint", "1");
                }
              }
            }}
            disabled={streaming || (!docEditing && !content.trim())}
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
        </Tip>
        <Tip label="复制">
          <button
            onClick={() => void copyContent()}
            disabled={!content.trim()}
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
          >
            {copied ? <Check size={14} className="text-emerald-500" /> : <Copy size={14} />}
          </button>
        </Tip>
        <Tip label="下载">
          <button
            onClick={downloadDoc}
            disabled={!content.trim()}
            className="flex h-7 w-7 items-center justify-center rounded-md text-neutral-500 transition-colors hover:bg-black/5 hover:text-neutral-800 disabled:cursor-default disabled:text-neutral-300"
          >
            <Download size={14} />
          </button>
        </Tip>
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
          // min-h 兜底：手机横屏竖直空间太小，flex-1 会被固定段挤成几十像素——
          // 卡保住可读下限，右栏整体转为栏内滚动
          "relative mx-auto mt-2 min-h-[220px] w-full max-w-[880px] flex-1 overflow-hidden rounded-xl border bg-white shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors",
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
        {/* 右下角实时字数；面试讲稿另按语速折算预估时长，精确到秒（英文按词数，中文按字数） */}
        {content.trim() ? (
          <span className="pointer-events-none absolute right-4 bottom-2 select-none text-[11px] tabular-nums text-neutral-400">
            {docWords(content)} 字
            {isInterview ? ` · 约 ${interviewDurationLabel(docPlain(content), language, speed)}` : ""}
          </span>
        ) : null}
      </div>

      {/* 事实锁：提示行 + 管理弹窗（确认/撤销只在弹窗内生效） */}
      {content.trim() ? (
        <FactLock
          body={docPlain(content)}
          factsText={factsText}
          approved={approved}
          onApprove={approveNum}
          onUndo={undoNum}
        />
      ) : null}

      {/* 下区：随场景分流的素材区（回复=往来邮件，面试=经历+讲稿设置，其余=经历/荣誉勾选）。
          固定带高让正文卡高度与场景无关（套磁信满列表实测 198px），卡内自行滚动；
          短屏（手机横屏）按 30vh 缩，别让固定带吃掉正文卡 */}
      <div className="mx-auto mt-2 h-[min(198px,30vh)] w-full max-w-[880px] shrink-0">
        {useMaterials ? (
          // 经历/荣誉保持两栏卡片，点行走行下展开详情核对。
          // 面试场景荣誉不设勾选（奖项由 AI 自行取舍），格位换成讲稿设置卡。
          // 行高必须 minmax(0,1fr) 钉死：隐式 auto 行会随内容撑高，卡片 h-full 跟着长，内部滚动永远不触发、溢出被裁
          <div className="grid h-full grid-cols-2 grid-rows-[minmax(0,1fr)] gap-2.5">
            <CheckCard
              label="经历素材"
              countText={`${expIds.length}/${experiences.length}`}
              emptyText="档案里暂无经历素材"
              onToggle={(id) => setExpIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
              rows={experiences.map((e) => ({
                id: e.id,
                checked: expIds.includes(e.id),
                primary: e.title,
                detail: <ExpDetail exp={e} />,
              }))}
            />
            {isInterview ? (
              calibOn ? (
                <CalibrationCard
                  language={language}
                  onExit={() => setCalibOn(false)}
                  onAdopt={(v) => {
                    pickSpeed(language as "中文" | "英文", v);
                    setCalibOn(false);
                  }}
                />
              ) : (
                <InterviewSettingsCard
                  duration={duration}
                  pickDuration={pickDuration}
                  language={language}
                  pickLanguage={pickLanguage}
                  speed={speed}
                  pickSpeed={pickSpeed}
                  onBeginCalib={() => setCalibOn(true)}
                />
              )
            ) : (
              <CheckCard
                label="荣誉奖项"
                countText={`${awdIds.length}/${awards.length}`}
                emptyText="档案里暂无荣誉奖项"
                onToggle={(id) => setAwdIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]))}
                rows={awards.map((a) => ({
                  id: a.id,
                  checked: awdIds.includes(a.id),
                  primary: a.content,
                  detail: <AwardDetail award={a} />,
                }))}
              />
            )}
          </div>
        ) : (
          <MailCheckCard mails={mails} mailIds={mailIds} onToggle={onToggleMail} advisorName={advisorName} />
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
          setContent(editBase);
          setDocEditing(false);
          onDiscard();
          toast.error("邮件草稿已丢弃", { duration: 3000 });
          setConfirmExit(false);
        }}
        onConfirm={() => {
          void (async () => {
            if (await save()) {
              setDocEditing(false);
              setEditBase(content);
            }
            setConfirmExit(false);
          })();
        }}
      />
    </section>
  );
}
