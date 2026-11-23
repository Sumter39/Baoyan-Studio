"use client";

import "katex/dist/katex.min.css";
import { ImageIcon } from "lucide-react";
import { memo, useEffect, useMemo, useRef } from "react";
import Markdown, { type Components } from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";
import { parseFigureDest } from "@/features/courses/md";
import { cn } from "@/lib/utils";

/** 文件名（小写）→ LearnFile id：MD 插图按文件名对到已上传的图 */
export type FigureMap = Record<string, number>;

/** 模型输出的 \[...\] / \(...\) 统一成 remark-math 认的 $ 语法（代码围栏与已有 $$ 块内不动） */
function preprocessMath(md: string): string {
  const lines = md.split(/\r?\n/);
  const out: string[] = [];
  let inFence = false;
  let inDisplay = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      out.push(line);
      continue;
    }
    if (inFence) {
      out.push(line);
      continue;
    }
    if (inDisplay) {
      out.push(line);
      if (/^\s*\$\$\s*$/.test(line)) inDisplay = false;
      continue;
    }
    if (/^\s*\$\$\s*$/.test(line)) {
      inDisplay = true;
      out.push(line);
      continue;
    }
    if (/^\s*\\\[\s*$/.test(line)) {
      out.push(line.replace(/^\s*(\\\[)\s*$/, "$$"));
      let j = i + 1;
      while (j < lines.length && !/^\s*\\\]\s*$/.test(lines[j])) out.push(lines[j++]);
      if (j < lines.length) {
        out.push(lines[j].replace(/^\s*(\\\])\s*$/, "$$"));
        i = j;
      }
      continue;
    }
    // 行内代码段原样保留，其余片段转换 \(...\) 与单行 \[...\]
    out.push(
      line
        .split(/(`+[^`]*`+)/g)
        .map((part, idx) =>
          idx % 2
            ? part
            : part
                .replace(/(?<!\\)\\\[([^\n]*?)(?<!\\)\\\]/g, (_m, expr: string) => `$$${expr}$$`)
                .replace(/(?<!\\)\\\(([^\n]*?)(?<!\\)\\\)/g, (_m, expr: string) => `$${expr}$`),
        )
        .join(""),
    );
  }
  return out.join("\n");
}

/** 正文行号 → 标题锚点：与 parseHeadings 同口径（只数 ###–######，跳过代码围栏） */
function headingIdsByLine(content: string, prefix?: string): Map<number, string> {
  const map = new Map<number, string>();
  if (!prefix) return map;
  let inFence = false;
  let index = 0;
  content.split(/\r?\n/).forEach((line, i) => {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      return;
    }
    if (!inFence && /^#{3,6}\s+/.test(line)) map.set(i + 1, `${prefix}-h${index++}`);
  });
  return map;
}

const alignClass = (align?: string) =>
  align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left";

/** 复习资料渲染：GFM + KaTeX；标题锚点、插图映射沿用课程工作台原有口径 */
function MarkdownViewImpl({
  content,
  figureMap = {},
  anchorPrefix,
}: {
  content: string;
  figureMap?: FigureMap;
  anchorPrefix?: string;
}) {
  const md = useMemo(() => preprocessMath(content), [content]);
  const ids = useMemo(() => headingIdsByLine(content, anchorPrefix), [content, anchorPrefix]);
  const rootRef = useRef<HTMLDivElement>(null);

  // 内容区较窄时宽公式会被裁切；不用滚动条，按可用宽度等比缩小（最小 0.62）
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let raf = 0;
    let lastWidth = -1;
    const fit = () => {
      raf = 0;
      for (const el of root.querySelectorAll<HTMLElement>(".katex-display")) {
        el.style.removeProperty("--md-math-scale");
        const available = el.clientWidth;
        const natural = el.scrollWidth;
        if (available > 0 && natural > available + 1) {
          el.style.setProperty("--md-math-scale", String(Math.max(0.62, (available - 2) / natural)));
        }
      }
    };
    const schedule = () => {
      if (!raf) raf = requestAnimationFrame(fit);
    };
    schedule();
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width ?? -1;
      if (w === lastWidth) return;
      lastWidth = w;
      schedule();
    });
    ro.observe(root);
    void document.fonts.ready.then(schedule);
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, [md, figureMap]);

  const components = useMemo<Components>(
    () => ({
      h1: ({ children }) => <h2 className="mb-4! mt-6! first:mt-0! text-[19px] font-semibold leading-[1.25] tracking-[-0.01em] text-[#171717]">{children}</h2>,
      h2: ({ children }) => <h2 className="mb-4! mt-6! first:mt-0! text-[19px] font-semibold leading-[1.25] tracking-[-0.01em] text-[#171717]">{children}</h2>,
      h3: ({ node, children }) => (
        <h3
          id={ids.get(node?.position?.start.line ?? -1)}
          className="mb-4! mt-6! scroll-mt-6 text-[16.5px] font-semibold leading-[1.25] tracking-[-0.01em] text-[#171717]"
        >
          {children}
        </h3>
      ),
      h4: ({ node, children }) => (
        <h4 id={ids.get(node?.position?.start.line ?? -1)} className="mb-4! mt-6! scroll-mt-6 text-[14.5px] font-semibold leading-[1.25] text-[#171717]">
          {children}
        </h4>
      ),
      h5: ({ node, children }) => (
        <h4 id={ids.get(node?.position?.start.line ?? -1)} className="mb-4! mt-6! scroll-mt-6 text-[14.5px] font-semibold leading-[1.25] text-[#171717]">
          {children}
        </h4>
      ),
      h6: ({ node, children }) => (
        <h4 id={ids.get(node?.position?.start.line ?? -1)} className="mb-4! mt-6! scroll-mt-6 text-[14.5px] font-semibold leading-[1.25] text-[#171717]">
          {children}
        </h4>
      ),
      p: ({ children }) => <p className="mb-4! mt-0! text-[14px] leading-[22px] text-neutral-700">{children}</p>,
      ul: ({ className, children }) => (
        <ul
          className={cn(
            "mb-[0.7em]! mt-0! pl-5 marker:text-neutral-300",
            String(className ?? "").includes("contains-task-list") ? "list-none pl-0" : "list-disc",
          )}
        >
          {children}
        </ul>
      ),
      ol: ({ children }) => (
        <ol className="mb-[0.7em]! mt-0! list-decimal pl-5 marker:text-neutral-400">{children}</ol>
      ),
      li: ({ children }) => <li className="text-[14px] leading-[22px] text-neutral-700">{children}</li>,
      blockquote: ({ children }) => (
        <blockquote className="my-0! rounded-[2px] border-l-[5px] border-neutral-300 bg-neutral-100/80 px-4 py-2 text-neutral-600">
          {children}
        </blockquote>
      ),
      a: ({ href, children }) => {
        const external = !!href && /^https?:\/\//.test(href);
        return (
          <a
            href={href}
            className="text-blue-600 underline-offset-2 hover:underline"
            target={external ? "_blank" : undefined}
            rel={external ? "noreferrer" : undefined}
          >
            {children}
          </a>
        );
      },
      strong: ({ children }) => <strong className="font-semibold text-[#171717]">{children}</strong>,
      del: ({ children }) => <del className="text-neutral-400">{children}</del>,
      code: ({ className, children }) => (
        <code className={cn("rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.85em] text-neutral-800", className)}>
          {children}
        </code>
      ),
      pre: ({ children }) => (
        <pre className="not-prose mb-4! mt-0! overflow-x-auto rounded-[3px] border border-neutral-150 bg-neutral-50 p-4 font-mono text-[12.5px] leading-5 text-neutral-800 [&_code]:rounded-none [&_code]:bg-transparent [&_code]:p-0 [&_code]:text-[12.5px] [&_code]:text-neutral-800">
          {children}
        </pre>
      ),
      table: ({ children }) => (
        <div className="not-prose mb-[0.7em]! mt-0! overflow-x-auto rounded-lg border border-neutral-200">
          <table className="w-full border-collapse text-[13px] leading-5">{children}</table>
        </div>
      ),
      tr: ({ children }) => <tr className="border-b border-neutral-100 last:border-0">{children}</tr>,
      th: ({ align, children }) => (
        <th className={cn("border-b border-neutral-200 bg-neutral-50 px-[10px] py-[5px] font-medium text-neutral-600", alignClass(align))}>
          {children}
        </th>
      ),
      td: ({ align, children }) => (
        <td className={cn("px-[10px] py-[5px] align-top text-neutral-700", alignClass(align))}>{children}</td>
      ),
      img: ({ src, alt }) => {
        const { name, align } = parseFigureDest(String(src ?? ""));
        const fileId = figureMap[name];
        if (!fileId) {
          return (
            <span className="my-4 flex items-center gap-2 rounded-lg border border-dashed border-neutral-200 bg-neutral-50 px-3 py-2.5 text-[12px] text-neutral-500">
              <ImageIcon className="h-3.5 w-3.5 shrink-0 text-neutral-400" />
              <span className="truncate">{alt || name}</span>
            </span>
          );
        }
        return (
          <span className="my-4 block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={`/api/learn/files/${fileId}`}
              alt={alt ?? ""}
              draggable={false}
              className={cn(
                "block max-w-full rounded-lg border border-neutral-150",
                align === "center" ? "mx-auto" : align === "right" ? "ml-auto" : "",
              )}
            />
            {alt ? (
              <span
                className={cn(
                  "mt-1.5 block text-[11.5px] text-neutral-400",
                  align === "center" ? "text-center" : align === "right" ? "text-right" : "text-left",
                )}
              >
                {alt}
              </span>
            ) : null}
          </span>
        );
      },
      hr: () => <hr className="mb-4! mt-0! border-neutral-150" />,
      input: ({ checked, type }) =>
        type === "checkbox" ? (
          <input type="checkbox" checked={checked} readOnly className="mr-1.5 translate-y-[1px] accent-neutral-500" />
        ) : (
          <input type={type} />
        ),
    }),
    [figureMap, ids],
  );

  return (
    <div ref={rootRef} className="md-prose prose prose-neutral max-w-none text-[14px] leading-[22px] text-neutral-700">
      <Markdown
        remarkPlugins={[remarkGfm, remarkMath]}
        rehypePlugins={[[rehypeKatex, { output: "html" }]]}
        components={components}
      >
        {md}
      </Markdown>
    </div>
  );
}

/** 滚动只改变当前章/小节高亮，正文与插图映射不变时跳过 react-markdown 的整段重解析 */
export const MarkdownView = memo(MarkdownViewImpl);
