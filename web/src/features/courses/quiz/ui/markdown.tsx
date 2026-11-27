"use client";

/** 题目内容统一按 Markdown 渲染：题干/解析走块级，选项只取行内；$...$ 交给 KaTeX。 */

import type { Components } from "react-markdown";
import Markdown from "react-markdown";
import rehypeKatex from "rehype-katex";
import remarkGfm from "remark-gfm";
import remarkMath from "remark-math";

export function QuizMarkdown({ text, inline = false }: { text: string; inline?: boolean }) {
  if (!text.trim()) return null;
  const components: Components = inline
    ? {
        p: ({ children }) => <>{children}</>,
        ul: ({ children }) => <>{children}</>,
        ol: ({ children }) => <>{children}</>,
        li: ({ children }) => <>{children} </>,
      }
    : {
        p: ({ children }) => <p className="m-0 [&:not(:first-child)]:mt-2">{children}</p>,
        ul: ({ children }) => <ul className="my-1.5 list-disc pl-5">{children}</ul>,
        ol: ({ children }) => <ol className="my-1.5 list-decimal pl-5">{children}</ol>,
        li: ({ children }) => <li className="my-0.5">{children}</li>,
        blockquote: ({ children }) => (
          <blockquote className="my-2 border-l-2 border-neutral-200 pl-3 text-neutral-600">{children}</blockquote>
        ),
        a: ({ href, children }) => (
          <a href={href} target="_blank" rel="noreferrer" className="underline underline-offset-2">
            {children}
          </a>
        ),
        code: ({ className, children }) =>
          className?.includes("language-") ? (
            <code className={className}>{children}</code>
          ) : (
            <code className="rounded bg-neutral-100 px-1 py-0.5 font-mono text-[0.88em] text-neutral-800">{children}</code>
          ),
        pre: ({ children }) => (
          <pre className="my-2 overflow-x-auto rounded-md bg-neutral-50 p-3 font-mono text-[0.85em] leading-relaxed">
            {children}
          </pre>
        ),
        hr: () => <hr className="my-3 border-neutral-200" />,
      };
  return (
    <Markdown
      remarkPlugins={[remarkGfm, remarkMath]}
      rehypePlugins={[[rehypeKatex, { output: "html", strict: false }]]}
      components={components}
    >
      {text}
    </Markdown>
  );
}