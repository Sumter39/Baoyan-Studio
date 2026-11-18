"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { ImageIcon } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 文件名（小写）→ LearnFile id：MD 插图按文件名对到已上传的图 */
export type FigureMap = Record<string, number>;

type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "ul"; items: string[] }
  | { t: "ol"; items: string[] }
  | { t: "code"; lang: string; text: string }
  | { t: "math"; text: string }
  | { t: "table"; head: string[]; rows: string[][]; align: ("l" | "c" | "r")[] }
  | { t: "img"; alt: string; src: string }
  | { t: "hr" };

const BREAK_RE =
  /^\s*```|^\s*\$\$|^\s*\\\[|^(#{1,6})\s|^\s*\||^\s*[-*]\s+|^\s*\d+[.、)]\s+|^!\[/;

function parseTable(rows: string[]): Block {
  const cells = rows.map((r) =>
    r
      .trim()
      .replace(/^\|/, "")
      .replace(/\|$/, "")
      .split("|")
      .map((c) => c.trim()),
  );
  const isSep = (cs: string[]) =>
    cs.length > 0 && cs.every((c) => /^:?-{2,}:?$/.test(c.replace(/\s/g, "")));
  let head: string[] = [];
  let body = cells;
  let align: ("l" | "c" | "r")[] = [];
  if (cells.length >= 2 && isSep(cells[1])) {
    head = cells[0];
    body = cells.slice(2);
    align = cells[1].map((c) =>
      c.startsWith(":") && c.endsWith(":") ? "c" : c.endsWith(":") ? "r" : "l",
    );
  }
  const n = Math.max(head.length, ...body.map((r) => r.length), 1);
  const pad = (r: string[]) => Array.from({ length: n }, (_, i) => r[i] ?? "");
  return { t: "table", head: pad(head), rows: body.map(pad), align: Array.from({ length: n }, (_, i) => align[i] ?? "l") };
}

function parseBlocks(md: string): Block[] {
  const lines = md.split(/\r?\n/);
  const blocks: Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i++;
      continue;
    }
    const fence = /^\s*```(\w*)\s*$/.exec(line);
    if (fence) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*```\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "code", lang: fence[1] ?? "", text: buf.join("\n") });
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      const buf: string[] = [];
      i++;
      while (i < lines.length && !/^\s*\$\$\s*$/.test(lines[i])) buf.push(lines[i++]);
      i++;
      blocks.push({ t: "math", text: buf.join("\n") });
      continue;
    }
    const oneLineMath = /^\s*\$\$(.+)\$\$\s*$/.exec(line);
    if (oneLineMath) {
      blocks.push({ t: "math", text: oneLineMath[1] });
      i++;
      continue;
    }
    // \[...\] 独立公式（部分模型输出风格）
    if (/^\s*\\\[/.test(line)) {
      const oneLine = /^\s*\\\[(.+?)\\\]\s*$/.exec(line);
      if (oneLine) {
        blocks.push({ t: "math", text: oneLine[1] });
        i++;
        continue;
      }
      const buf: string[] = [line.replace(/^\s*\\\[/, "")];
      i++;
      while (i < lines.length && !/\\\]\s*$/.test(lines[i])) buf.push(lines[i++]);
      if (i < lines.length) buf.push(lines[i++].replace(/\\\]\s*$/, ""));
      blocks.push({ t: "math", text: buf.join("\n") });
      continue;
    }
    const h = /^(#{1,6})\s+(.*?)\s*$/.exec(line);
    if (h) {
      blocks.push({ t: "h", level: h[1].length, text: h[2] });
      i++;
      continue;
    }
    if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) {
      blocks.push({ t: "hr" });
      i++;
      continue;
    }
    const img = /^!\[([^\]]*)\]\(([^)\s]+)\)\s*$/.exec(line.trim());
    if (img) {
      blocks.push({ t: "img", alt: img[1], src: img[2] });
      i++;
      continue;
    }
    if (/^\s*\|/.test(line)) {
      const rows: string[] = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) rows.push(lines[i++]);
      blocks.push(parseTable(rows));
      continue;
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*[-*]\s+/, ""));
      blocks.push({ t: "ul", items });
      continue;
    }
    if (/^\s*\d+[.、)]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+[.、)]\s+/.test(lines[i]))
        items.push(lines[i++].replace(/^\s*\d+[.、)]\s+/, ""));
      blocks.push({ t: "ol", items });
      continue;
    }
    const buf = [line.trim()];
    i++;
    while (i < lines.length && lines[i].trim() && !BREAK_RE.test(lines[i])) buf.push(lines[i++].trim());
    blocks.push({ t: "p", text: buf.join(" ") });
  }
  return blocks;
}

function MathSpan({ expr, display }: { expr: string; display?: boolean }) {
  const html = useMemo(() => {
    try {
      return katex.renderToString(expr.trim(), {
        displayMode: !!display,
        throwOnError: false,
        output: "html",
      });
    } catch {
      return expr;
    }
  }, [expr, display]);
  if (display) {
    return (
      <span
        className="my-4 block overflow-x-auto py-1 text-[15px] leading-7"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    );
  }
  return <span className="mx-0.5 text-[15px]" dangerouslySetInnerHTML={{ __html: html }} />;
}

/** **加粗** 与 `行内代码`（数学已在外层拆走） */
function renderRich(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  const re = /\*\*([^*]+)\*\*|`([^`\n]+)`/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    if (m[1] !== undefined) {
      out.push(
        <strong key={`${key}b${k}`} className="font-semibold text-[#171717]">
          {m[1]}
        </strong>,
      );
    } else {
      out.push(
        <code
          key={`${key}c${k}`}
          className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.85em] text-neutral-800"
        >
          {m[2]}
        </code>,
      );
    }
    last = m.index + m[0].length;
    k++;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function renderInline(text: string, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  // $...$ 与 \(...\) 都是行内公式（模型两种都会输出）
  const re = /\$([^$\n]+)\$|\\\((.+?)\\\)/g;
  let last = 0;
  let k = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(...renderRich(text.slice(last, m.index), `${key}r${k}`));
    out.push(<MathSpan key={`${key}m${k}`} expr={m[1] ?? m[2] ?? ""} />);
    last = m.index + m[0].length;
    k++;
  }
  if (last < text.length) out.push(...renderRich(text.slice(last), `${key}t`));
  return out;
}

function BlockView({ b, figureMap }: { b: Block; figureMap: FigureMap }) {
  switch (b.t) {
    case "h": {
      if (b.level <= 2)
        return <h2 className="mt-9 text-[19px] font-semibold tracking-[-0.01em] text-[#171717] first:mt-0">{renderInline(b.text, `h${b.level}`)}</h2>;
      if (b.level === 3)
        return <h3 className="mb-1.5 mt-8 text-[16.5px] font-semibold tracking-[-0.01em] text-[#171717]">{renderInline(b.text, "h3")}</h3>;
      return <h4 className="mb-1 mt-6 text-[14.5px] font-semibold text-[#171717]">{renderInline(b.text, "h4")}</h4>;
    }
    case "p":
      return <p className="my-3 text-[14px] leading-[1.8] text-neutral-700">{renderInline(b.text, "p")}</p>;
    case "ul":
      return (
        <ul className="my-3 list-disc space-y-1.5 pl-5 marker:text-neutral-300">
          {b.items.map((it, idx) => (
            <li key={idx} className="text-[14px] leading-[1.75] text-neutral-700">
              {renderInline(it, `ul${idx}`)}
            </li>
          ))}
        </ul>
      );
    case "ol":
      return (
        <ol className="my-3 list-decimal space-y-1.5 pl-5 marker:text-neutral-400">
          {b.items.map((it, idx) => (
            <li key={idx} className="text-[14px] leading-[1.75] text-neutral-700">
              {renderInline(it, `ol${idx}`)}
            </li>
          ))}
        </ol>
      );
    case "code":
      return (
        <pre className="my-3 overflow-x-auto rounded-lg border border-neutral-150 bg-neutral-50 p-3 font-mono text-[12.5px] leading-5 text-neutral-800">
          {b.text}
        </pre>
      );
    case "math":
      return <MathSpan display expr={b.text} />;
    case "table": {
      const alignCls = { l: "text-left", c: "text-center", r: "text-right" };
      return (
        <div className="my-4 overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full border-collapse text-[13px] leading-5">
            <thead>
              <tr>
                {b.head.map((c, idx) => (
                  <th
                    key={idx}
                    className={cn(
                      "border-b border-neutral-200 bg-neutral-50 px-2.5 py-1.5 font-medium text-neutral-600",
                      alignCls[b.align[idx] ?? "l"],
                    )}
                  >
                    {renderInline(c, `th${idx}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {b.rows.map((r, ri) => (
                <tr key={ri} className="border-b border-neutral-100 last:border-0">
                  {r.map((c, ci) => (
                    <td key={ci} className={cn("px-2.5 py-1.5 align-top text-neutral-700", alignCls[b.align[ci] ?? "l"])}>
                      {renderInline(c, `td${ri}-${ci}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    case "img": {
      const base = decodeURIComponent(b.src.split("/").pop() ?? "").toLowerCase();
      const fileId = figureMap[base];
      if (!fileId) {
        return (
          <div className="my-4 flex items-center gap-2 rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-3 py-2.5 text-[12px] text-neutral-500">
            <ImageIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
            <span className="truncate">{b.alt || base}</span>
          </div>
        );
      }
      return (
        <figure className="my-4">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/learn/files/${fileId}`}
            alt={b.alt}
            className="max-w-full rounded-lg border border-neutral-150"
          />
          {b.alt ? (
            <figcaption className="mt-1.5 text-center text-[11.5px] text-neutral-400">{b.alt}</figcaption>
          ) : null}
        </figure>
      );
    }
    case "hr":
      return <hr className="my-6 border-neutral-150" />;
  }
}

/** 复习资料渲染：标题 / 段落 / 列表 / 表格 / 代码块 / 图片 / LaTeX 公式（行内与独立） */
export function MarkdownView({ content, figureMap = {} }: { content: string; figureMap?: FigureMap }) {
  const blocks = useMemo(() => parseBlocks(content), [content]);
  return (
    <div>
      {blocks.map((b, i) => (
        <BlockView key={i} b={b} figureMap={figureMap} />
      ))}
    </div>
  );
}
