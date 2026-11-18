"use client";

import { ArrowUp, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { MarkdownView, type FigureMap } from "@/features/courses/md-view";
import { BotAvatar, ThinkingOrbs } from "@/features/courses/chat/agent-ui";

export type ChatMsg = { id: number; role: string; content: string };

const QUICK_ASKS = ["这章的核心考点？", "最容易错的地方讲一道题", "列一下本章知识框架"];

/** 右侧辅助对话：上下文锁定当前章节，回答基于本章复习资料（Markdown + LaTeX） */
export function ChatPane({
  chapterTitle,
  messages,
  streamingText,
  busy,
  figureMap,
  onSend,
  onClose,
}: {
  chapterTitle: string;
  messages: ChatMsg[];
  streamingText: string | null;
  busy: boolean;
  figureMap: FigureMap;
  onSend: (text: string) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const empty = messages.length === 0 && streamingText === null;

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length, streamingText]);

  function send() {
    const text = draft.trim();
    if (!text || busy) return;
    setDraft("");
    onSend(text);
  }

  return (
    <div className="flex h-full flex-col">
      {/* 头：章节上下文 */}
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-neutral-150 px-3">
        <BotAvatar size={18} />
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-neutral-500">
          {chapterTitle}
        </span>
        <button
          type="button"
          aria-label="收起对话"
          onClick={onClose}
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-neutral-400 transition-colors duration-300 hover:bg-neutral-50 hover:text-neutral-700"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 消息流 */}
      <div className="min-h-0 flex-1 overflow-y-auto px-3.5 py-4">
        {empty ? (
          <div className="flex h-full flex-col justify-center gap-2">
            <p className="text-[12px] text-neutral-400">就本章提问，回答基于本章资料</p>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_ASKS.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => onSend(q)}
                  className="rounded-full border border-neutral-200 bg-white px-2.5 py-1 text-[11.5px] text-neutral-600 transition-colors duration-300 hover:border-neutral-300 hover:bg-neutral-50 hover:text-neutral-900"
                >
                  {q}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-br-md bg-neutral-900 px-3 py-2 text-[12.5px] leading-5 text-white">
                    {m.content}
                  </p>
                </div>
              ) : (
                <div key={m.id} className="flex gap-2">
                  <BotAvatar size={20} className="mt-0.5" />
                  <div className="min-w-0 flex-1">
                    <MarkdownView content={m.content} figureMap={figureMap} />
                  </div>
                </div>
              ),
            )}
            {streamingText !== null ? (
              <div className="flex gap-2">
                <BotAvatar size={20} className="mt-0.5" />
                <div className="min-w-0 flex-1">
                  {streamingText ? (
                    <MarkdownView content={streamingText} figureMap={figureMap} />
                  ) : (
                    <ThinkingOrbs className="py-2" />
                  )}
                </div>
              </div>
            ) : null}
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      {/* 输入 */}
      <div className="shrink-0 border-t border-neutral-150 p-2.5">
        <div className="flex items-end gap-1.5 rounded-xl border border-neutral-200 bg-white px-2.5 py-1.5 transition-colors focus-within:border-neutral-300">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                send();
              }
            }}
            rows={2}
            placeholder="对这一章提问…"
            className="max-h-28 min-h-9 flex-1 resize-none bg-transparent text-[12.5px] leading-5 text-neutral-800 outline-none placeholder:text-neutral-300"
          />
          <button
            type="button"
            aria-label="发送"
            onClick={send}
            disabled={!draft.trim() || busy}
            className={cn(
              "flex h-7 w-7 shrink-0 items-center justify-center rounded-lg transition-all duration-300",
              draft.trim() && !busy
                ? "bg-neutral-900 text-white hover:bg-neutral-700"
                : "bg-neutral-100 text-neutral-300",
            )}
          >
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
}
