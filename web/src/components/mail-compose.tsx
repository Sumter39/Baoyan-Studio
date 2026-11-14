"use client";

import { useEffect, useRef, useState } from "react";
import {
  Folder,
  Loader2,
  Paperclip,
  PenLine,
  Search,
  Send,
  X,
} from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Popover } from "@/components/ui/popover";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { RichText } from "@/components/rich-text";
import { RichToolbar, useFormatToolbar } from "@/components/rich-toolbar";
import { docPlain, docWords, plainToDocHtml } from "@/lib/doc-html";
import { clearDraft, loadDraft, saveDraft } from "@/lib/draft-store";
import type { AdvisorRow } from "@/lib/advisors";
import { cn, fmtSize } from "@/lib/utils";

/** 撰写栏待发送附件：origin=local（本地文件）/ library（材料库文件）；error 非空为超限失败态 */
export type PendingAtt = {
  key: string;
  name: string;
  size: number;
  origin: "local" | "library";
  file?: File;
  materialId?: number;
  error?: string;
};

type LibFile = { id: number; name: string; category: string; ext: string; size: number; kind: string };

/** 撰写卡：主题 + 富文本 + 附件 + 发送（二次确认）。草稿与发送状态自持；发送成功回调 onSent，父层负责刷新往来列表 */
export function MailCompose({
  advisor,
  initialDraft,
  onSent,
}: {
  advisor: AdvisorRow;
  /** AI 文书「放进发送框」带来的草稿：挂载时注入主题与正文 */
  initialDraft?: { advisorId: number; subject: string; body: string; html?: string } | null;
  onSent: () => void;
}) {
  const [subject, setSubject] = useState("");
  /** 撰写框富文本（HTML 片段）；纯文本正文由 docPlain 派生 */
  const [draftHtml, setDraftHtml] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** 待发送附件：本地文件或材料库文件；error 非空 = 超限失败态，不参与发送且发送按钮禁用 */
  const [pendingAtt, setPendingAtt] = useState<PendingAtt[]>([]);
  const [libFiles, setLibFiles] = useState<LibFile[] | null>(null);
  const [libQuery, setLibQuery] = useState("");
  const attInputRef = useRef<HTMLInputElement>(null);
  const attSeq = useRef(0);
  /** 撰写框底层元素：工具栏 execCommand 的作用对象 */
  const richElRef = useRef<HTMLDivElement | null>(null);
  const { fmt, runCmd } = useFormatToolbar(() => richElRef.current);
  const ATTACH_MAX_TOTAL = 45 * 1024 * 1024;

  // 材料库清单：挂载拉一次，供「从材料库选附件」
  useEffect(() => {
    void fetch("/api/mail/attachable")
      .then((r) => r.json())
      .then((j) => j.ok && setLibFiles(j.files))
      .catch(() => {});
  }, []);

  const addFiles = (incoming: { name: string; size: number; origin: "local" | "library"; file?: File; materialId?: number }[]) => {
    if (!incoming.length) return;
    let total = pendingAtt.filter((a) => !a.error).reduce((n, a) => n + a.size, 0);
    const next = incoming.map((f) => {
      if (f.size > ATTACH_MAX_TOTAL) {
        return { key: `a${++attSeq.current}`, ...f, error: "单个文件超过 45MB 上限" };
      }
      if (total + f.size > ATTACH_MAX_TOTAL) {
        return { key: `a${++attSeq.current}`, ...f, error: "加入后总大小超过 45MB 上限" };
      }
      total += f.size;
      return { key: `a${++attSeq.current}`, ...f };
    });
    setPendingAtt((prev) => [...prev, ...next]);
  };

  // —— 草稿持久化（服务端专用草稿库，与主库隔离）：按导师分键。
  //     主题+正文防抖写透；附件一并持久化（本地文件落 BLOB、材料库附件记 id）；
  //     切对话/跳板块/刷新回来都自动恢复进撰写框；只有发送成功才清 ——
  const draftKey = (id: number) => `mail-${id}`;
  const draftRef = useRef({ id: advisor.id, subject, html: draftHtml });
  draftRef.current = { id: advisor.id, subject, html: draftHtml };
  const attsRef = useRef(pendingAtt);
  attsRef.current = pendingAtt;
  const prevAdvisorIdRef = useRef(advisor.id);
  const writeDraftNow = () => {
    void saveDraft(
      draftKey(draftRef.current.id),
      {
        subject: draftRef.current.subject,
        html: draftRef.current.html,
        libraryAtts: attsRef.current
          .filter((a) => a.origin === "library" && a.materialId)
          .map((a) => ({ materialId: a.materialId, name: a.name, size: a.size })),
      },
      attsRef.current.filter((a) => a.origin === "local" && a.file && !a.error).map((a) => a.file!),
    );
  };

  // 切换对话：旧草稿立即写透（防抖兜底）→ 异步载入新对话草稿（含附件恢复）；
  // 优先级：放进发送框的一次性交接 > 草稿 > 空白（正文空时主题走 Re: 自动预填）
  useEffect(() => {
    let alive = true;
    if (prevAdvisorIdRef.current !== advisor.id) writeDraftNow(); // refs 里还是旧对话的草稿
    prevAdvisorIdRef.current = advisor.id;
    setPendingAtt([]);
    if (initialDraft && initialDraft.advisorId === advisor.id) {
      setSubject(initialDraft.subject);
      setDraftHtml(initialDraft.html?.trim() ? initialDraft.html : plainToDocHtml(initialDraft.body));
      return;
    }
    (async () => {
      const d = await loadDraft<{ subject?: string; html?: string; libraryAtts?: { materialId: number; name: string; size: number }[] }>(draftKey(advisor.id));
      if (!alive) return;
      const data = d?.data ?? {};
      const restored = !!((data.html ?? "").trim() || (data.subject ?? "").trim());
      setSubject(data.subject ?? "");
      setDraftHtml(data.html ?? "");
      if (d) {
        const rebuilt: PendingAtt[] = d.files.map((f) => ({
          key: `a${++attSeq.current}`,
          name: f.name,
          size: f.size,
          origin: "local",
          file: f,
        }));
        for (const la of data.libraryAtts ?? [])
          rebuilt.push({ key: `a${++attSeq.current}`, name: la.name, size: la.size, origin: "library", materialId: la.materialId });
        setPendingAtt(rebuilt);
      }
      if (restored || !advisor.email) return;
      let reqAlive = true;
      fetch(`/api/mail/send?advisorId=${advisor.id}`)
        .then((r) => r.json())
        .then((j) => {
          if (reqAlive && j.ok) setSubject((cur) => (cur.trim() ? cur : j.subject));
        })
        .catch(() => {});
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id, advisor.email]);

  // 写透：主题/正文/附件随编辑落草稿库（防抖 400ms）
  useEffect(() => {
    const t = window.setTimeout(writeDraftNow, 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftHtml, subject, advisor.id, pendingAtt]);

  // AI 文书带来的草稿：优先于主题预填注入撰写栏（正文带格式注入）
  useEffect(() => {
    if (initialDraft && initialDraft.advisorId === advisor.id) {
      setSubject(initialDraft.subject);
      setDraftHtml(initialDraft.html?.trim() ? initialDraft.html : plainToDocHtml(initialDraft.body));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialDraft]);

  // 确认后才真实发送；不绑任何快捷键，Enter 只换行，避免误发。
  // 附件有失败态（超限）时禁止发送；材料库来源的附件发送时经文件接口取内容。
  const doSend = async () => {
    const bodyText = docPlain(draftHtml);
    if (!bodyText || sending || pendingAtt.some((a) => a.error)) return;
    setSending(true);
    setConfirmOpen(false);
    try {
      const form = new FormData();
      form.set("advisorId", String(advisor.id));
      form.set("subject", subject);
      form.set("body", bodyText);
      form.set("html", draftHtml);
      for (const a of pendingAtt.filter((x) => !x.error)) {
        if (a.origin === "local" && a.file) {
          form.append("attachments", a.file, a.name);
        } else if (a.origin === "library" && a.materialId) {
          const res = await fetch(`/api/files/file?id=${a.materialId}`);
          if (!res.ok) throw new Error(`材料库文件读取失败：${a.name}`);
          form.append("attachments", new File([await res.blob()], a.name));
        }
      }
      const res = await fetch("/api/mail/send", { method: "POST", body: form })
        .then((r) => r.json())
        .catch(() => ({ ok: false, error: "网络错误" }));
      if (res.ok) {
        toast.success(`邮件已发送至 ${advisor.email}`);
        try {
          void clearDraft(draftKey(advisor.id)); // 发送成功 = 草稿完成使命
        } catch {}
        setDraftHtml("");
        setDraftHtml("");
        setPendingAtt([]);
        onSent();
        void fetch(`/api/mail/send?advisorId=${advisor.id}`)
          .then((r) => r.json())
          .then((j) => j.ok && setSubject(j.subject));
      } else {
        toast.error(res.error ?? "发送失败");
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "发送失败");
    } finally {
      setSending(false);
    }
  };

  return (
    <>
      {/* 撰写栏：真实邮件只准点按钮 + 二次确认；不绑快捷键，Enter 仅换行，防误发 */}
      <div className="shrink-0 border-t border-neutral-100 bg-white px-3 py-2.5">
        {/* 一体化输入卡片：主题与正文共用外框，聚焦时边框加深并带轻阴影 */}
        <div className="rounded-lg border border-border-subtle bg-white transition-[border-color,box-shadow] duration-200 focus-within:border-neutral-400 focus-within:shadow-[0_1px_6px_rgba(0,0,0,0.06)]">
          {/* 主题：铅笔常显 + hover 浅底，让「可改」一眼可辨；圆角跟随卡片内弧，浅底直角会盖住弧线 */}
          <label className="group flex h-8 cursor-text items-center rounded-t-[7px] border-b border-neutral-100 transition-colors hover:bg-neutral-50/70 focus-within:bg-neutral-50">
            <PenLine size={11} className="ml-2.5 shrink-0 text-neutral-300 transition-colors group-hover:text-neutral-500 group-focus-within:text-neutral-600" />
            <input
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              placeholder="主题（留空则按档案与线程自动生成）"
              className="h-full w-full min-w-0 border-0 bg-transparent pl-2 pr-2.5 text-[12px] text-content-default outline-none placeholder:text-neutral-300"
            />
          </label>
          <div className="border-b border-neutral-100 px-1.5 py-1">
            <RichToolbar onCmd={runCmd} active={fmt} />
          </div>
          <RichText
            editorRef={(el) => (richElRef.current = el)}
            value={draftHtml}
            onChange={setDraftHtml}
            placeholder={`写给 ${advisor.name}（真实邮件，发送前会再确认）…`}
            className="max-h-52 min-h-[64px] w-full overflow-y-auto px-2.5 py-2 text-[12.5px] leading-5 text-content-default [&_blockquote]:my-1 [&_blockquote]:border-l-2 [&_blockquote]:border-neutral-200 [&_blockquote]:pl-2 [&_p]:my-0.5"
          />
        </div>
        {pendingAtt.length ? (
          <div className="mt-1.5 flex flex-wrap gap-1">
            {pendingAtt.map((a) => (
              <TooltipProvider key={a.key} delay={300}>
                <Tooltip>
                  <TooltipTrigger
                    render={
                      <span
                        style={{ animation: a.error ? "att-shake 240ms ease-out, att-in 160ms ease-out" : "att-in 160ms ease-out" }}
                        className={cn(
                          "flex max-w-[240px] cursor-default items-center gap-1 rounded border px-1.5 py-0.5 text-[11px]",
                          a.error ? "border-red-200 bg-red-50 text-red-600" : "border-border-subtle bg-neutral-50 text-content-default",
                        )}
                      />
                    }
                  >
                    <FileTypeIcon ext={a.name.includes(".") ? a.name.split(".").pop()! : ""} size={13} className="shrink-0" />
                    <span className="truncate">{a.name}</span>
                    <span className={cn("shrink-0", a.error ? "text-red-400" : "text-neutral-400")}>{fmtSize(a.size)}</span>
                    {a.error ? <span className="shrink-0 text-red-500">{a.error}</span> : null}
                    <button
                      onClick={() => setPendingAtt(pendingAtt.filter((x) => x.key !== a.key))}
                      title="移除"
                      className="shrink-0 rounded text-neutral-400 transition-colors hover:bg-neutral-200 hover:text-neutral-700"
                    >
                      <X size={10} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="top">{a.error ?? a.name}</TooltipContent>
                </Tooltip>
              </TooltipProvider>
            ))}
          </div>
        ) : null}
        <div className="mt-1.5 flex items-center justify-between">
          <div className="flex items-center gap-1">
            <input
              ref={attInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                addFiles(
                  Array.from(e.target.files ?? []).map((f) => ({ name: f.name, size: f.size, origin: "local" as const, file: f })),
                );
                e.target.value = "";
              }}
            />
            <button
              onClick={() => attInputRef.current?.click()}
              title="添加"
              className="flex h-7 items-center gap-1 rounded-md border border-border-subtle px-2 text-[11.5px] text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-50"
            >
              <Paperclip size={11} />
              附件
            </button>
            {libFiles && libFiles.length ? (
              <Popover
                summary={
                  <span className="flex h-7 items-center gap-1 rounded-md border border-border-subtle px-2 text-[11.5px] text-neutral-600 transition-colors hover:border-neutral-300 hover:bg-neutral-50">
                    <Folder size={11} />
                    材料库
                  </span>
                }
                summaryClass="shrink-0"
                title="选附件"
                align="left"
                side="top"
              >
                {(close) => {
                  const q = libQuery.trim().toLowerCase();
                  const hit = libFiles.filter((f) => !q || f.name.toLowerCase().includes(q) || f.category.toLowerCase().includes(q));
                  const groups = new Map<string, LibFile[]>();
                  for (const f of hit) {
                    const list = groups.get(f.category) ?? [];
                    list.push(f);
                    groups.set(f.category, list);
                  }
                  return (
                    <div className="w-max min-w-72 max-w-[440px]" style={{ animation: "picker-in 160ms ease-out" }}>
                      {/* 动态宽度：随最长文件名伸缩，288~440px；超上限由行内截断 + tooltip 兜底 */}
                      <div className="sticky top-0 z-10 flex items-center gap-1 border-b border-border-subtle bg-white px-1.5 py-1">
                        <Search size={11} className="shrink-0 text-neutral-400" />
                        <input
                          value={libQuery}
                          onChange={(e) => setLibQuery(e.target.value)}
                          placeholder="搜索材料…"
                          className="h-6 w-full rounded bg-neutral-50 px-1.5 text-[11.5px] outline-none focus:bg-neutral-100"
                        />
                      </div>
                      <div className="max-h-56 overflow-y-auto py-1">
                        {[...groups.entries()].map(([cat, files]) => (
                          <div key={cat}>
                            <div className="px-2 pb-0.5 pt-1.5 text-[10px] text-neutral-400">{cat}</div>
                            {files.map((f) => (
                              <TooltipProvider key={f.id} delay={300}>
                              <Tooltip>
                              <button
                                key={f.id}
                                onClick={async () => {
                                  try {
                                    const res = await fetch(`/api/files/file?id=${f.id}`);
                                    if (!res.ok) throw new Error();
                                    const blob = await res.blob();
                                    addFiles([
                                      { name: f.name, size: blob.size, origin: "library", file: new File([blob], f.name, { type: blob.type }) },
                                    ]);
                                    close();
                                  } catch {
                                    toast.error("读取材料库文件失败");
                                  }
                                }}
                                className="flex w-full items-center justify-between gap-2 px-2 py-1 text-left text-[12px] transition-colors hover:bg-neutral-100"
                              >
                                <TooltipTrigger render={<span className="flex min-w-0 cursor-default items-center gap-1.5" />}>
                                  <FileTypeIcon ext={f.ext} size={13} />
                                  <span className="min-w-0 truncate text-content-default">{f.name}</span>
                                </TooltipTrigger>
                                <span className="shrink-0 text-[10px] text-neutral-400">{fmtSize(f.size)}</span>
                              </button>
                                <TooltipContent side="top">{f.name}</TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                            ))}
                          </div>
                        ))}
                        {hit.length === 0 ? <p className="px-2.5 py-2 text-[11.5px] text-neutral-400">没有匹配的材料</p> : null}
                      </div>
                    </div>
                  );
                }}
              </Popover>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <span className="text-[10.5px] tabular-nums text-neutral-300">{docWords(draftHtml)} 字</span>
            <button
              onClick={() => setConfirmOpen(true)}
              disabled={sending || !docPlain(draftHtml).trim() || pendingAtt.some((a) => a.error)}
              title={
                pendingAtt.some((a) => a.error)
                  ? "有超限失败的附件，请先移除"
                  : "发送真实邮件"
              }
              className="flex h-7 items-center gap-1 rounded-md bg-neutral-900 px-3 text-[11.5px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:cursor-default disabled:bg-neutral-200 disabled:text-neutral-400"
            >
              {sending ? <Loader2 size={11} className="animate-spin" /> : <Send size={11} />}
              {sending ? "发送中…" : "发送邮件"}
            </button>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        tone="neutral"
        title="发送"
        subtitle={advisor.name}
        description={
          <>
            收件人：{advisor.email}
            <br />
            主题：{subject || "（发送时按档案自动生成）"}
            {pendingAtt.length ? (
              <>
                <br />
                附件：{pendingAtt.map((f) => `${f.name}（${fmtSize(f.size)}）`).join("、")}
              </>
            ) : null}
          </>
        }
        confirmText="确认发送"
        busy={sending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => void doSend()}
      />
    </>
  );
}
