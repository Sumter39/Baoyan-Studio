"use client";

import { VersionGraphDialog as GraphDialog, type GraphCommit } from "@/components/version-graph";
import { canonDocBlocks, diffDocBlocks } from "@/lib/doc-html";
import type { CommitRow } from "@/lib/writer";
import type { ChatMsg } from "@/lib/ai/agent/types";

/**
 * writer 版本图谱弹窗：泳道图谱、悬停卡与恢复钮在公共层 components/version-graph，
 * 这里注入 writer 的 HTML 块级 diff 详情与「指令 = messages[messageIndex-1]」解析。
 */
export function VersionGraphDialog({
  open,
  onClose,
  commits,
  headId,
  messages,
  onRestoreRequest,
}: {
  open: boolean;
  onClose: () => void;
  commits: CommitRow[];
  headId: number | null;
  messages: ChatMsg[];
  onRestoreRequest: (c: CommitRow) => void;
}) {
  const nodes: GraphCommit[] = commits.map((c) => ({
    id: c.id,
    parentId: c.parentId,
    action: c.action,
    content: c.content,
    words: c.words,
    additions: c.additions,
    deletions: c.deletions,
    messageId: c.messageIndex,
  }));
  // 指令解析：messageIndex 是 messages 数组下标（1 = 第 1 条用户消息）
  const promptOfMessage = (idx: number): string | null => {
    const m = messages[idx - 1];
    return m?.role === "user" && m.content.trim() ? m.content : null;
  };
  return (
    <GraphDialog
      open={open}
      onClose={onClose}
      commits={nodes}
      headId={headId}
      detailFor={(node, prev) =>
        prev
          ? diffDocBlocks(prev.content ?? "", node.content ?? "").map((h, i) => ({
              type: h.type,
              node: <span key={i} dangerouslySetInnerHTML={{ __html: h.html }} />,
            }))
          : canonDocBlocks(node.content ?? "").map((html, i) => ({
              type: "ctx" as const,
              node: <span key={i} dangerouslySetInnerHTML={{ __html: html }} />,
            }))
      }
      promptOfMessage={promptOfMessage}
      onRestoreRequest={(n) => {
        const raw = commits.find((c) => c.id === n.id);
        if (raw) onRestoreRequest(raw);
      }}
    />
  );
}
