"use client";

import { useMemo, useState } from "react";
import { QUOTE_MARK, QUOTE_START, splitQuoted } from "@/lib/mail-quote";
import { cn } from "@/lib/utils";

export type MailMsg = {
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

export type Att = { name: string; ext: string; size: number };

const fmtHM = (iso: string) => {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 微信式时间戳：今天只显时刻，昨天「昨天 HH:mm」，更早写具体日期（跨年带年份） */
export function stampLabel(iso: string) {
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
export const TIME_GAP_MIN = 3;

/** 头像：取名字首字；「我」用尘蓝浅底深字，对方中性灰（气泡同族色系） */
export function Avatar({ name, self }: { name: string; self?: boolean }) {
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
        title="查看原信"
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
export function Body({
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
