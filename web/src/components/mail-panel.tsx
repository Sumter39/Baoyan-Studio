"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Download, ExternalLink, Folder, Loader2, MailPlus, Paperclip, Pencil, PenLine, RefreshCw, Search, Send, X } from "lucide-react";
import { toast } from "sonner";
import { MailBind } from "@/components/mail-bind";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Popover } from "@/components/ui/popover";
import { FileTypeIcon } from "@/components/file-type-icon";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { FilePreview } from "@/components/file-preview";
import type { AdvisorRow } from "@/lib/advisors";
import { QUOTE_MARK, QUOTE_START, splitQuoted } from "@/lib/mail-quote";
import { cn, fmtSize } from "@/lib/utils";

type MailMsg = {
  id: number;
  direction: string;
  subject: string;
  body: string;
  html: string;
  attachments: string;
  sentAt: string;
  inReplyTo: string | null;
  messageId: string | null;
};

type Att = { name: string; ext: string; size: number };

/** 撰写栏待发送附件：origin=local（本地文件）/ library（材料库文件）；error 非空为超限失败态 */
type PendingAtt = {
  key: string;
  name: string;
  size: number;
  origin: "local" | "library";
  file?: File;
  materialId?: number;
  error?: string;
};

type LibFile = { id: number; name: string; category: string; ext: string; size: number; kind: string };

const fmtHM = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 微信式时间戳：今天只显时刻，昨天「昨天 HH:mm」，更早写具体日期（跨年带年份） */
function stampLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const hm = fmtHM(iso);
  if (sameDay(d, now)) return hm;
  if (sameDay(d, yesterday)) return `昨天 ${hm}`;
  const day = `${d.getMonth() + 1}月${d.getDate()}日 ${hm}`;
  return d.getFullYear() === now.getFullYear() ? day : `${d.getFullYear()}年${day}`;
}

/** 距上一条消息超过这个分钟数就插入一条时间行（微信同款规则） */
const TIME_GAP_MIN = 3;

/** 按绑定账号的域名给网页版邮箱入口 */
function webmailUrl(email: string | null | undefined) {
  const domain = email?.split("@")[1]?.toLowerCase() ?? "";
  if (domain === "gmail.com") return "https://mail.google.com/";
  if (domain === "qq.com" || domain === "foxmail.com") return "https://mail.qq.com/";
  if (["163.com", "126.com", "yeah.net"].includes(domain)) return "https://mail.163.com/";
  if (["outlook.com", "hotmail.com", "live.com"].includes(domain)) return "https://outlook.live.com/mail/";
  return domain ? `https://mail.${domain}/` : "";
}

/** 头像：取名字首字；「我」用尘蓝浅底深字，对方中性灰（气泡同族色系） */
function Avatar({ name, self }: { name: string; self?: boolean }) {
  return (
    <div
      className={cn(
        "flex size-8 shrink-0 select-none items-center justify-center rounded-md text-[13px] font-medium",
        self ? "bg-[#a9cdf7] text-[#27538f]" : "bg-bg-emphasis text-content-default",
      )}
    >
      {self ? "我" : name.slice(0, 1)}
    </div>
  );
}

/** 正文清洗：行首缩进还原成全角空格（保留「空两格」），整段去掉无内容的空行 */
function cleanBody(raw: string) {
  return raw
    .replace(/&nbsp;/gi, "\u00a0")
    .split("\n")
    .map((line) => {
      const head = line.match(/^[\u00a0 ]+/)?.[0];
      if (!head) return line.replace(/\u00a0/g, " ");
      // 行首的不间断空格视为段首缩进，用全角空格表达；正文中间的照常转半角
      return `${head.replace(/\u00a0/g, "\u3000")}${line.slice(head.length).replace(/\u00a0/g, " ")}`;
    })
    .filter((line) => line.trim().length > 0)
    .join("\n")
    .trim();
}

/** 引用条（微信式）：能定位到原信时显示「名字 + 摘要」，点击打开原信详情；否则回退为可展开的引用块 */
function Quote({
  text,
  html,
  out,
  name,
  target,
  onOpen,
}: {
  text?: string;
  html?: string;
  out: boolean;
  name: string;
  target?: number | null;
  onOpen?: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  // 摘要：HTML 按块级元素断行后取纯文本；压平换行并剥掉「----邮件原文----」「发件人：…」这类引文头行
  const snippet = useMemo(() => {
    let raw = text ?? "";
    if (html !== undefined) {
      const doc = new DOMParser().parseFromString(html, "text/html");
      // textContent 不含块级换行，先在每个块后插一个换行文本节点
      doc.body.querySelectorAll("p, div, tr, li, h1, h2, h3, blockquote, br").forEach((el) => el.after("\n"));
      raw = doc.body.textContent ?? "";
    }
    const lines = raw
      .split("\n")
      .map((l) => l.trim())
      .filter((l) => l && !QUOTE_START.test(l) && !/^(收件人|抄\s*送|主题|日期|发送时间|发件时间|时\s*间)\s*[：:]/.test(l));
    return lines.join(" ").replace(/\s+/g, " ").trim().slice(0, 120);
  }, [html, text]);

  if (target) {
    return (
      <div
        onClick={(e) => {
          e.stopPropagation();
          onOpen?.(target);
        }}
        title="点击跳转到原信"
        className={cn(
          "mt-1.5 cursor-pointer rounded-md border-l-2 px-2.5 py-1.5 text-[11.5px] leading-[1.55] transition-colors",
          out
            ? "border-[#8ab6ee] bg-white/60 hover:bg-white/85"
            : "border-neutral-300 bg-bg-subtle hover:bg-bg-emphasis",
        )}
      >
        <span className="mr-1 font-medium text-content-muted">{name}</span>
        <span className="line-clamp-2 break-words text-content-subtle">{snippet}</span>
      </div>
    );
  }

  return (
    <div
      onClick={(e) => {
        e.stopPropagation();
        setOpen((v) => !v);
      }}
      className={cn(
        "mt-1.5 cursor-pointer rounded-md px-2.5 py-1.5 text-[11.5px] leading-[1.6] transition-colors",
        out ? "bg-white/60 hover:bg-white/85" : "bg-bg-subtle hover:bg-bg-emphasis",
      )}
    >
      {html?.trim() ? (
        <div className={cn("break-words text-content-subtle [&_blockquote]:m-0 [&_div]:m-0 [&_p]:m-0", !open && "line-clamp-2")}>
          <span dangerouslySetInnerHTML={{ __html: html }} />
        </div>
      ) : (
        <div className={cn("whitespace-pre-wrap break-words text-content-subtle", !open && "line-clamp-2")}>
          {text}
        </div>
      )}
    </div>
  );
}

/** 拆消毒 HTML：先深度删除无内容的空块（Word 导出爱用空 <p> 模拟空行，常嵌在 wrapper 里），再按顶层块剥引文 */
function splitHtmlBlocks(html: string): { main: string; quote: string; tail: string; total: number } {
  const doc = new DOMParser().parseFromString(html, "text/html");
  // 后序清空块：无文本且无图片的 p/div/li/blockquote/ol/ul/table/tr 一律删，嵌多深都逃不掉
  doc.body.querySelectorAll("p, div, li, blockquote, ol, ul, table, tr").forEach((el) => {
    if (!(el.textContent ?? "").trim() && !el.querySelector("img")) el.remove();
  });
  // 压掉 <br> 空行：段首/段尾的 br、连串 br（藏在有文字的段落里，空块清洗够不到）
  let shrunk = true;
  while (shrunk) {
    shrunk = false;
    doc.body.querySelectorAll("br").forEach((br) => {
      const prevMeaning = (() => {
        let s = br.previousSibling;
        while (s && s.nodeType === 3 && !(s.textContent ?? "").trim()) s = s.previousSibling;
        return s;
      })();
      // 前一个有效兄弟也是 br → 连串，删
      if (prevMeaning?.nodeType === 1 && (prevMeaning as Element).tagName === "BR") {
        br.remove();
        shrunk = true;
        return;
      }
      // 段尾 br：其后只剩空白文本或 br（不管隔着几层闭合标签，父链同理会查）
      const restEmpty = (() => {
        for (let n = br.nextSibling; n; n = n.nextSibling) {
          if (n.nodeType === 3 && (n.textContent ?? "").trim()) return false;
          if (n.nodeType === 1) {
            const el = n as Element;
            if (el.tagName !== "BR" && (el.textContent ?? "").trim()) return false;
            if (el.tagName !== "BR" && el.querySelector("img")) return false;
          }
        }
        return true;
      })();
      if (restEmpty) {
        br.remove();
        shrunk = true;
      }
    });
  }
  // 裸文本节点包进 span：QQ 邮箱正文常是元素之间的散文本（如「<span>逸恺</span>您好，谢谢来信…」），
  // 只遍历元素会把整段丢掉；节点内的换行还原为 <br>
  const wrapBareText = (parent: Element) => {
    const docu = parent.ownerDocument!;
    for (const n of [...parent.childNodes]) {
      if (n.nodeType !== 3) continue;
      const t = (n.textContent ?? "").replace(/^[ \t\r\n]+|[ \t\r\n]+$/g, "");
      if (!t) continue;
      const span = docu.createElement("span");
      // 连续换行折叠为一个 <br>：空行按正文口径清洗掉，只保留换行结构
      t.split(/\n+/).forEach((line, i) => {
        if (i > 0) span.appendChild(docu.createElement("br"));
        span.appendChild(docu.createTextNode(line));
      });
      parent.replaceChild(span, n);
    }
  };
  wrapBareText(doc.body);
  let nodes = [...doc.body.children] as HTMLElement[];
  // 整封信包在一个 wrapper div 里时下钻一层（Word 导出常这样）
  if (nodes.length === 1 && nodes[0].children.length > 0) {
    wrapBareText(nodes[0]);
    nodes = [...nodes[0].children] as HTMLElement[];
  }
  const kept = nodes.filter((el) => (el.textContent ?? "").trim().length > 0);
  const qi = kept.findIndex((el, i) => {
    const t = (el.textContent ?? "").trim();
    return QUOTE_MARK.test(t) || (i > 0 && QUOTE_START.test(t));
  });
  // 引文连续段：从引文起点起，后续块仍长得像引文头/分隔线就继续收；第一个不像的（落款、补充说明）划回正文，保住原文顺序
  let qe = kept.length;
  if (qi !== -1) {
    qe = qi + 1;
    while (qe < kept.length && QUOTE_START.test((kept[qe].textContent ?? "").trim())) qe++;
  }
  const main = kept.slice(0, qi === -1 ? kept.length : qi).map((el) => el.outerHTML).join("");
  const quote = qi === -1 ? "" : kept.slice(qi, qe).map((el) => el.outerHTML).join("");
  const tail = qe < kept.length ? kept.slice(qe).map((el) => el.outerHTML).join("") : "";
  // 折叠字数只看正文，引用不算（引用已收进引用条，不该触发「展开全文」）
  const total = kept
    .slice(0, qi === -1 ? kept.length : qi)
    .reduce((n, el) => n + (el.textContent ?? "").trim().length, 0);
  return { main, quote, tail, total };
}

/** HTML 正文：原生保留对齐/缩进/加粗，空段已滤，超长折叠用 max-height（HTML 不能按字截断） */
function HtmlBody({
  html,
  out,
  quoteName,
  quoteTarget,
  onOpen,
}: {
  html: string;
  out: boolean;
  quoteName: string;
  quoteTarget?: number | null;
  onOpen?: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const { main, quote, tail, total } = useMemo(() => splitHtmlBlocks(html), [html]);
  const LIMIT = 700;
  const long = total > LIMIT;
  return (
    <div className="text-[12.5px] leading-[1.7] [&_a]:underline [&_blockquote]:m-0 [&_div]:m-0 [&_p]:m-0">
      <div className={cn(!open && long && "max-h-[300px] overflow-hidden")}>
        <span dangerouslySetInnerHTML={{ __html: main }} />
      </div>
      {quote ? <Quote html={quote} out={out} name={quoteName} target={quoteTarget} onOpen={onOpen} /> : null}
      {/* 引文块之后的尾随内容（落款、补充说明）保序渲染在引用条后面 */}
      {tail ? <span className="block" dangerouslySetInnerHTML={{ __html: tail }} /> : null}
      {long ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className="mt-1 block text-[11.5px] text-content-subtle transition-colors hover:text-content-emphasis"
        >
          {open ? "收起" : `展开全文（${total} 字）`}
        </button>
      ) : null}
    </div>
  );
}

/** 纯文本正文：去空行/保缩进，两端对齐，剥离引文成引用条，长文按字截断 */
function TextBody({
  text,
  out,
  quoteName,
  quoteTarget,
  onOpen,
}: {
  text: string;
  out: boolean;
  quoteName: string;
  quoteTarget?: number | null;
  onOpen?: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const { main, quote } = splitQuoted(cleanBody(text));
  const LIMIT = 700;
  const long = main.length > LIMIT;
  const shown = long && !open ? `${main.slice(0, LIMIT)}…` : main;
  return (
    <div className="text-[12.5px] leading-[1.7]">
      <div className="whitespace-pre-wrap break-words text-justify">{shown}</div>
      {quote ? <Quote text={quote} out={out} name={quoteName} target={quoteTarget} onOpen={onOpen} /> : null}
      {long ? (
        <button
          onClick={(e) => {
            e.stopPropagation();
            setOpen((v) => !v);
          }}
          className="mt-1 block text-[11.5px] text-content-subtle transition-colors hover:text-content-emphasis"
        >
          {open ? "收起" : `展开全文（${main.length} 字）`}
        </button>
      ) : null}
    </div>
  );
}

/** 正文渲染：有消毒 HTML 走 HTML（保留原始排版），否则回退纯文本管线 */
function Body({
  text,
  html,
  out,
  quoteName,
  quoteTarget,
  onOpen,
}: {
  text: string;
  html?: string;
  out: boolean;
  quoteName: string;
  quoteTarget?: number | null;
  onOpen?: (id: number) => void;
}) {
  return html ? (
    <HtmlBody html={html} out={out} quoteName={quoteName} quoteTarget={quoteTarget} onOpen={onOpen} />
  ) : (
    <TextBody text={text} out={out} quoteName={quoteName} quoteTarget={quoteTarget} onOpen={onOpen} />
  );
}

/** 导师往来邮件对话面板：页面右侧原位固定栏，不是抽屉 */
export function MailPanel({
  advisor,
  onEdit,
  onClose,
  /** 同步可能推进导师意向（已发信→待确认），通知列表刷新 */
  onChanged,
}: {
  advisor: AdvisorRow;
  onEdit: () => void;
  onClose: () => void;
  onChanged?: () => void;
}) {
  const [mails, setMails] = useState<MailMsg[] | null>(null);
  const [hasAccount, setHasAccount] = useState<boolean | null>(null);
  /** 绑定的收件账号（打开网页版邮箱用） */
  const [accountEmail, setAccountEmail] = useState<string | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [bindOpen, setBindOpen] = useState(false);
  const [previewAtt, setPreviewAtt] = useState<
    { mailId: number; index: number; name: string; ext: string; size: number } | null
  >(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  /** 引用条跳回原信后短暂高亮的气泡 */
  const [flashId, setFlashId] = useState<number | null>(null);
  const flashTimer = useRef<number | null>(null);

  const load = async () => {
    const res = await fetch(`/api/mail/messages?advisorId=${advisor.id}`).then((r) => r.json());
    if (res.ok) setMails(res.mails);
  };

  useEffect(() => {
    setMails(null);
    setDraft("");
    setPendingAtt([]);
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id]);

  useEffect(() => {
    void fetch("/api/mail/account")
      .then((r) => r.json())
      .then((res) => {
        setHasAccount(res.ok && res.accounts.length > 0);
        setAccountEmail(res.ok && res.accounts.length > 0 ? res.accounts[0].email : null);
      });
  }, [bindOpen]);

  // 新消息到达时贴底（等两帧，折叠截断与字体布局稳定后再量 scrollHeight）
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !mails) return;
    requestAnimationFrame(() => requestAnimationFrame(() => {
      el.scrollTop = el.scrollHeight;
    }));
  }, [mails]);

  const sync = async () => {
    setSyncing(true);
    const res = await fetch("/api/mail/sync", { method: "POST" })
      .then((r) => r.json())
      .catch(() => ({ ok: false, error: "网络错误" }));
    setSyncing(false);
    if (res.ok) {
      const added = res.results.reduce((n: number, r: { added: number }) => n + r.added, 0);
      toast.success(added ? `同步到 ${added} 封新邮件` : "已是最新");
    } else {
      toast.error(res.error ?? res.results?.[0]?.error ?? "同步失败");
    }
    onChanged?.();
    void load();
  };

  // 全局心跳（MailSyncHeartbeat）每 5 分钟同步一次，拉到新邮件广播 mail:synced；
  // 这里只负责刷新当前对话列表，手动同步仍走上方刷新按钮
  useEffect(() => {
    const onSynced = () => void load();
    window.addEventListener("mail:synced", onSynced);
    return () => window.removeEventListener("mail:synced", onSynced);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id]);

  // —— 发送邮件 ——
  const [subject, setSubject] = useState("");
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  /** 待发送附件：本地文件或材料库文件；error 非空 = 超限失败态，不参与发送且发送按钮禁用 */
  const [pendingAtt, setPendingAtt] = useState<PendingAtt[]>([]);
  const [libFiles, setLibFiles] = useState<LibFile[] | null>(null);
  const [libQuery, setLibQuery] = useState("");
  const attInputRef = useRef<HTMLInputElement>(null);
  const attSeq = useRef(0);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const ATTACH_MAX_TOTAL = 45 * 1024 * 1024;


  // 正文自适应高度：随内容生长到约 8 行封顶，切换对话/清空后回缩
  const resizeDraft = () => {
    const el = draftRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 208)}px`;
  };
  useEffect(() => {
    resizeDraft();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, advisor.id]);

  // 材料库清单：面板挂载拉一次，供「从材料库选附件」
  useEffect(() => {
    void fetch("/api/mail/attachable")
      .then((r) => r.json())
      .then((j) => j.ok && setLibFiles(j.files))
      .catch(() => {});
  }, [bindOpen]);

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

  // 切换对话时拉取主题预填：有往来信 = Re: 原主题；空对话 = 按档案信息拼首封主题
  useEffect(() => {
    setDraft("");
    setSubject("");
    if (!advisor.email) return;
    let alive = true;
    fetch(`/api/mail/send?advisorId=${advisor.id}`)
      .then((r) => r.json())
      .then((j) => {
        if (alive && j.ok) setSubject(j.subject);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [advisor.id, advisor.email]);

  // 确认后才真实发送；不绑任何快捷键，Enter 只换行，避免误发。
  // 附件有失败态（超限）时禁止发送；材料库来源的附件发送时经文件接口取内容。
  const doSend = async () => {
    if (!draft.trim() || sending || pendingAtt.some((a) => a.error)) return;
    setSending(true);
    setConfirmOpen(false);
    try {
      const form = new FormData();
      form.set("advisorId", String(advisor.id));
      form.set("subject", subject);
      form.set("body", draft);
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
        setDraft("");
        setPendingAtt([]);
        onChanged?.();
        void load();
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

  // messageId → 本地 id，用于 Re: 引用条定位原信
  const byMid = useMemo(() => {
    const map = new Map<string, number>();
    for (const m of mails ?? []) if (m.messageId) map.set(m.messageId, m.id);
    return map;
  }, [mails]);

  /** 找被引用的原信：优先 inReplyTo（Message-ID），退化为同主题（去掉 Re:/Fwd:/回复：/转发： 前缀）且更早的一封 */
  const findQuoteTarget = (m: MailMsg): number | null => {
    if (m.inReplyTo && byMid.has(m.inReplyTo)) return byMid.get(m.inReplyTo)!;
    const base = m.subject
      .replace(/^\s*(?:回复\s*[：:]|转发\s*[：:]|Re(\[\d+\])?\s*[:：]\s*|Fwd(\[\d+\])?\s*[:：]\s*)/i, "")
      .trim();
    if (!base || !mails) return null;
    for (let i = mails.length - 1; i >= 0; i--) {
      const c = mails[i];
      if (c.id !== m.id && c.sentAt < m.sentAt && c.subject.trim() === base) return c.id;
    }
    return null;
  };

  /** 引用条跳回原信：聊天区内滚动居中（不动外层页面），目标气泡柔和高亮 ~1.6s 后淡出 */
  const jumpTo = (id: number) => {
    const chat = scrollRef.current;
    const el = chat?.querySelector<HTMLElement>(`[data-mid="${id}"]`);
    if (chat && el) {
      const cRect = chat.getBoundingClientRect();
      const eRect = el.getBoundingClientRect();
      chat.scrollTo({
        top: chat.scrollTop + (eRect.top - cRect.top) - (chat.clientHeight - el.clientHeight) / 2,
        behavior: "smooth",
      });
    }
    setFlashId(id);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlashId(null), 1600);
  };

  const grouped = useMemo(() => {
    if (!mails) return [];
    const out: { date: string; items: MailMsg[] }[] = [];
    for (const m of mails) {
      const date = m.sentAt.slice(0, 10);
      const last = out[out.length - 1];
      if (last?.date === date) last.items.push(m);
      else out.push({ date, items: [m] });
    }
    return out;
  }, [mails]);

  return (
    <>
      <MailBind open={bindOpen} onClose={() => setBindOpen(false)} />
      {previewAtt ? (
        <FilePreview
          file={previewAtt}
          url={(download) =>
            `/api/mail/attachment?id=${previewAtt.mailId}&i=${previewAtt.index}${download ? "&dl=1" : ""}`
          }
          onClose={() => setPreviewAtt(null)}
        />
      ) : null}
      <aside className="flex h-full w-full shrink-0 flex-col overflow-hidden rounded-xl border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)]">
        {/* 头部：微信式身份栏 */}
        <header className="flex items-center gap-3 border-b border-border-subtle px-4 py-3">
          <Avatar name={advisor.name} />
          <div className="min-w-0 flex-1">
            <div className="truncate text-[14px] font-semibold text-content-emphasis">
              {advisor.name}
              {advisor.title ? <span className="ml-1.5 text-[11.5px] font-normal text-neutral-400">{advisor.title}</span> : null}
            </div>
            <div className="truncate text-[11px] text-neutral-400">
              {[advisor.school, advisor.college].filter(Boolean).join(" · ")}
              {advisor.field ? <span className="text-neutral-300">｜{advisor.field}</span> : null}
            </div>
          </div>
          <button
            onClick={() => {
              if (!accountEmail) return;
              window.open(webmailUrl(accountEmail), "_blank", "noopener");
            }}
            disabled={!accountEmail}
            title={accountEmail ? `打开 ${accountEmail} 的网页版邮箱` : "先绑定邮箱"}
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-40"
          >
            <ExternalLink size={13} />
          </button>
          <button
            onClick={() => void sync()}
            disabled={syncing || !hasAccount}
            title={hasAccount ? "检查新邮件" : "先绑定邮箱"}
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800 disabled:opacity-40"
          >
            {syncing ? <Loader2 size={13} className="animate-spin" /> : <RefreshCw size={13} />}
          </button>
          <button
            onClick={onEdit}
            title="编辑资料"
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
          >
            <Pencil size={13} />
          </button>
          <button
            onClick={onClose}
            title="关闭"
            className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
          >
            <X size={15} />
          </button>
        </header>

        {/* 同步行 */}
        <div className="flex items-center gap-2 border-b border-neutral-100 px-4 py-1.5">
          <span className="flex-1 font-mono text-[11px] text-neutral-400">{advisor.email || "未存邮箱"}</span>
          {mails?.length ? <span className="text-[11px] text-neutral-300">{mails.length} 封往来</span> : null}
          {!hasAccount ? (
            <button
              onClick={() => setBindOpen(true)}
              className="flex h-6 items-center gap-1 rounded-md bg-neutral-900 px-2 text-[11px] font-medium text-white transition-colors hover:bg-neutral-800"
            >
              <MailPlus size={10} />
              绑定邮箱
            </button>
          ) : null}
        </div>

        {/* 对话流：浅灰聊天区。overscroll-contain 挡住滚动链，滚到头不会带动外层页面；细滚动条见 chat-scroll */}
        <div ref={scrollRef} className="chat-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain bg-bg-subtle px-5 pb-8 pt-4">
          {hasAccount === false && !mails?.length ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed border-neutral-200 bg-white px-3 py-6 text-center">
              <span className="text-[12.5px] text-neutral-500">绑定邮箱后，往来套磁信自动归到导师名下</span>
              <button
                onClick={() => setBindOpen(true)}
                className="h-8 rounded-md bg-neutral-900 px-3 text-[12px] font-medium text-white transition-colors hover:bg-neutral-800"
              >
                去绑定
              </button>
            </div>
          ) : mails === null ? (
            <div className="flex justify-center py-8">
              <Loader2 size={16} className="animate-spin text-neutral-300" />
            </div>
          ) : mails.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 py-8 text-center">
              <span className="text-[12.5px] text-neutral-400">
                {advisor.email ? "还没有和这位导师的往来" : "先给这位导师补上邮箱"}
              </span>
            </div>
          ) : (
            <div className="flex flex-col gap-7">
              {grouped.map((g, gi) => (
                <div key={g.date} className="flex flex-col gap-5">
                  {g.items.map((m, mi) => {
                    const atts: Att[] = JSON.parse(m.attachments || "[]");
                    const out = m.direction === "out";
                    const first = gi === 0 && mi === 0;
                    const newDay = mi === 0;
                    // 同一往来的 Re: 主题不逐条重复，只在主题变化时显示
                    const prevSubject = mi > 0 ? g.items[mi - 1].subject : null;
                    const showSubject = m.subject && m.subject !== prevSubject;
                    // 时间行：换日必显；同日内距上一条超过 3 分钟也显（微信式），非今天/昨天带具体日期
                    const prevMail = mi > 0 ? g.items[mi - 1] : null;
                    const gapMin = prevMail
                      ? (new Date(m.sentAt).getTime() - new Date(prevMail.sentAt).getTime()) / 60000
                      : Infinity;
                    const showTime = newDay || gapMin >= TIME_GAP_MIN;
                    const quoteTarget = findQuoteTarget(m);
                    // 引用条署名：被引用的是哪一方（找不到原信时按气泡方向的对面推断）
                    const quoteName = quoteTarget
                      ? mails?.find((x) => x.id === quoteTarget)?.direction === "out"
                        ? "我"
                        : advisor.name
                      : out
                        ? advisor.name
                        : "我";
                    return (
                      <div key={m.id} data-mid={m.id} className="flex flex-col gap-1.5 scroll-mt-2">
                        {/* 居中时间戳：微信式（今天显时刻 / 昨天带「昨天」 / 更早带具体日期） */}
                        {showTime ? (
                          <div className="text-center text-[10.5px] text-neutral-400">{stampLabel(m.sentAt)}</div>
                        ) : null}
                        <div className={cn("flex items-start gap-2.5", out ? "flex-row-reverse" : "flex-row")}>
                          <Avatar name={advisor.name} self={out} />
                          <div className={cn("flex max-w-[560px] flex-col", out ? "items-end" : "items-start")}>
                            {out ? null : (
                              <span className="mb-0.5 text-[10.5px] text-neutral-400">{advisor.name}</span>
                            )}
                            <div
                              className={cn(
                                "rounded-lg px-3 py-2",
                                out
                                  ? "rounded-tr-sm bg-[#c9e1fc] text-content-default"
                                  : "rounded-tl-sm border border-black/[0.06] bg-white text-content-default",
                                // 引用条跳回原信的高亮：一圈柔和尘蓝光晕，1.6s 后自然淡出
                                flashId === m.id && "ring-2 ring-[#8ab6ee] shadow-[0_0_0_5px_rgba(150,190,240,0.3)]",
                              )}
                            >
                              {showSubject ? (
                                <div className="mb-1 text-[11px] font-medium text-content-muted">{m.subject}</div>
                              ) : null}
                              {m.body || m.html ? (
                                <Body
                                  text={m.body}
                                  html={m.html?.trim() ? m.html : undefined}
                                  out={out}
                                  quoteName={quoteName}
                                  quoteTarget={quoteTarget}
                                  onOpen={jumpTo}
                                />
                              ) : null}
                              {atts.length > 0 ? (
                                <div className="mt-1.5 flex flex-col gap-1">
                                  {atts.map((a, i) => (
                                    <div
                                      key={i}
                                      className={cn(
                                        "flex items-center gap-1 rounded-md text-[11.5px] transition-opacity",
                                        out ? "bg-white/70" : "bg-bg-muted",
                                      )}
                                    >
                                      <button
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          setPreviewAtt({ mailId: m.id, index: i, name: a.name, ext: a.ext, size: a.size });
                                        }}
                                        title="预览"
                                        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-black/[0.04]"
                                      >
                                        <FileTypeIcon ext={a.ext} size={13} className="shrink-0" />
                                        <span className="max-w-[220px] truncate text-content-default">{a.name}</span>
                                        <span className="shrink-0 text-[10px] text-content-muted">
                                          {Math.max(1, Math.round(a.size / 1024))} KB
                                        </span>
                                      </button>
                                      <a
                                        href={`/api/mail/attachment?id=${m.id}&i=${i}&dl=1`}
                                        onClick={(e) => e.stopPropagation()}
                                        title="下载（保留原文件名）"
                                        className="flex size-6 shrink-0 items-center justify-center rounded text-content-subtle transition-colors hover:bg-black/[0.06] hover:text-content-emphasis"
                                      >
                                        <Download size={11} />
                                      </a>
                                    </div>
                                  ))}
                                </div>
                              ) : null}
                            </div>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* 撰写栏：真实邮件只准点按钮 + 二次确认；不绑快捷键，Enter 仅换行，防误发 */}
        {hasAccount && advisor.email ? (
          <div className="shrink-0 border-t border-neutral-100 bg-white px-3 py-2.5">
            {/* 一体化输入卡片：主题与正文共用外框，聚焦时边框加深并带轻阴影 */}
            <div className="rounded-lg border border-border-subtle bg-white transition-[border-color,box-shadow] duration-200 focus-within:border-neutral-400 focus-within:shadow-[0_1px_6px_rgba(0,0,0,0.06)]">
              {/* 主题：铅笔常显 + hover 浅底，让「可改」一眼可辨 */}
              <label className="group flex h-8 cursor-text items-center border-b border-neutral-100 transition-colors hover:bg-neutral-50/70 focus-within:bg-neutral-50">
                <PenLine size={11} className="ml-2.5 shrink-0 text-neutral-300 transition-colors group-hover:text-neutral-500 group-focus-within:text-neutral-600" />
                <input
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="主题（留空则按档案与线程自动生成）"
                  className="h-full w-full min-w-0 border-0 bg-transparent pl-2 pr-2.5 text-[12px] text-content-default outline-none placeholder:text-neutral-300"
                />
              </label>
              <textarea
                ref={draftRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={`写给 ${advisor.name}（真实邮件，发送前会再确认）…`}
                rows={3}
                className="max-h-52 w-full resize-none border-0 bg-transparent px-2.5 py-2 text-[12.5px] leading-5 text-content-default outline-none placeholder:text-neutral-300"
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
                  title="添加本地附件"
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
                    title="从材料库选附件"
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
                <span className="text-[10.5px] tabular-nums text-neutral-300">{draft.length} 字</span>
                <button
                  onClick={() => setConfirmOpen(true)}
                  disabled={sending || !draft.trim() || pendingAtt.some((a) => a.error)}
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
        ) : null}
      </aside>

      <ConfirmDialog
        open={confirmOpen}
        tone="neutral"
        title="发送这封邮件？"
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
