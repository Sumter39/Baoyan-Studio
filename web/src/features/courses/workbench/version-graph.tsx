"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { History } from "lucide-react";
import { toast } from "@/lib/toast";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { VersionGraphDialog, type GraphCommit, type GraphDetailBlock } from "@/components/version-graph";
import type { WorkbenchChapter } from "@/features/courses/workbench/tabs";

type VersionRow = GraphCommit & { prompt: string | null; hint: string | null };
type VersionSnapshot = { rows: VersionRow[]; headId: number | null };

async function fetchVersionRows(courseId: number): Promise<VersionSnapshot> {
  const res = await fetch(`/api/learn/versions?courseId=${courseId}`);
  const j = (await res.json()) as {
    ok?: boolean;
    headId?: number | null;
    versions?: (Omit<VersionRow, "hint"> & { chapterHint: string | null })[];
  };
  if (!j.ok) return { rows: [], headId: null };
  return {
    rows: (j.versions ?? []).map((v) => ({ ...v, hint: v.chapterHint })),
    headId: j.headId ?? null,
  };
}

/**
 * 课程版本图谱弹窗：一门课一条链（跨对话共用）。数据自取（GET /api/learn/versions?courseId=，
 * 只传元数据不含正文）；详情按节点异步取块级 diff（GET ?versionId=）；恢复 = 整篇 MD 回到该版
 * （POST 记 restore 版），成功后把新 md 与重建的章节交回工作台，并重拉图谱（新增恢复节点）。
 */
export function CourseVersionGraph({
  courseId,
  courseName,
  onRestored,
  onClose,
  readOnly = false,
}: {
  courseId: number;
  courseName: string;
  /** 恢复成功：workbench 用新 md + 服务端重建的章节刷新快照（弹窗保持打开，图谱出现恢复节点） */
  onRestored: (md: string, chapters: WorkbenchChapter[]) => void;
  onClose: () => void;
  /** 只读档（演示页用）：可浏览节点与 diff，不提供恢复入口，保证零写入 */
  readOnly?: boolean;
}) {
  const [rows, setRows] = useState<VersionRow[] | null>(null);
  const [headId, setHeadId] = useState<number | null>(null);
  const [confirmNode, setConfirmNode] = useState<GraphCommit | null>(null);
  const [restoring, setRestoring] = useState(false);

  const fetchRows = useCallback(async () => {
    try {
      const next = await fetchVersionRows(courseId);
      setRows(next.rows);
      setHeadId(next.headId);
    } catch {
      setRows([]);
      setHeadId(null);
    }
  }, [courseId]);

  useEffect(() => {
    let active = true;
    void fetchVersionRows(courseId)
      .then((next) => {
        if (!active) return;
        setRows(next.rows);
        setHeadId(next.headId);
      })
      .catch(() => {
        if (active) setRows([]);
      });
    return () => {
      active = false;
    };
  }, [courseId]);

  // 指令解析：messageId = 该版对应的助手消息，指令文本服务端已解析好随行返回
  const promptById = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of rows ?? []) if (r.messageId != null && r.prompt) m.set(r.messageId, r.prompt);
    return m;
  }, [rows]);

  // 详情按节点向后端取：服务端还原该版与父版后算块级 diff（未变块已折叠）
  const detailLoader = useCallback(
    async (node: GraphCommit): Promise<GraphDetailBlock[]> => {
      const res = await fetch(`/api/learn/versions?versionId=${node.id}`);
      const j = (await res.json()) as { ok?: boolean; blocks?: { type: "add" | "del" | "ctx"; text: string }[] };
      if (!res.ok || !j.ok) return [];
      return (j.blocks ?? []).map((b) => ({
        type: b.type,
        node: <div className="whitespace-pre-wrap break-words">{b.text}</div>,
      }));
    },
    [],
  );

  async function doRestore(node: GraphCommit) {
    setRestoring(true);
    try {
      const res = await fetch("/api/learn/versions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId: node.id }),
      });
      const j = (await res.json()) as { ok?: boolean; error?: string; changed?: boolean; md?: string; chapters?: WorkbenchChapter[] };
      if (!res.ok || !j.ok) throw new Error(j.error ?? "恢复失败");
      if (j.changed && j.md) onRestored(j.md, j.chapters ?? []);
      setConfirmNode(null);
      await fetchRows();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "恢复失败");
    } finally {
      setRestoring(false);
    }
  }

  return (
    <>
      {rows ? (
        <VersionGraphDialog
          open
          onClose={onClose}
          commits={rows}
          headId={headId}
          title={`版本图谱 · ${courseName}`}
          detailLoader={detailLoader}
          promptOfMessage={(mid) => promptById.get(mid) ?? null}
          restoreHint={readOnly ? "演示模式：只读浏览，不提供恢复" : "把整篇 MD 恢复到这个版本（对话历史不变）"}
          onRestoreRequest={readOnly ? () => {} : (n) => setConfirmNode(n)}
        />
      ) : null}
      <ConfirmDialog
        open={confirmNode != null}
        tone="neutral"
        confirmIcon={<History size={13} />}
        title="恢复到此版"
        description="整篇 MD 将回到所选版本（含所有章节），当前内容会记为一个恢复版本；对话历史不变。"
        confirmText={restoring ? "恢复中…" : "恢复"}
        onCancel={() => setConfirmNode(null)}
        onConfirm={() => {
          if (confirmNode && !restoring) void doRestore(confirmNode);
        }}
      />
    </>
  );
}
