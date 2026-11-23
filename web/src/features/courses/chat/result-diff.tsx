"use client";

import { useEffect, useMemo, useState } from "react";
import { ResultCard } from "@/components/chat/result-card";
import { diffMdBlocks, mdWords } from "@/features/courses/md-diff";
import { MarkdownView, type FigureMap } from "@/features/courses/md-view";

/** 版本详情（?versionId=）：整篇 MD 相对父版的块级 diff（未变块已折叠）+ 该版全文 */
type VersionDetail = { blocks: { type: "add" | "del" | "ctx"; text: string }[]; md: string };

/** 折叠占位行（「……（N 块未变）……」）不是 md，走纯文本居中 */
const isCollapsePlaceholder = (text: string) => text.startsWith("……（");

function DiffBlocksView({ blocks, figureMap }: { blocks: { type: "add" | "del" | "ctx"; text: string }[]; figureMap: FigureMap }) {
  return (
    <div className="flex flex-col gap-2.5 text-[14px] leading-[1.625] text-neutral-800">
      {blocks.map((h, i) =>
        isCollapsePlaceholder(h.text) ? (
          <div key={i} className="text-center text-[12px] text-neutral-400">
            {h.text}
          </div>
        ) : h.type === "add" ? (
          <div key={i} className="-mx-1 rounded bg-emerald-50 px-1.5 py-1">
            <MarkdownView content={h.text} figureMap={figureMap} />
          </div>
        ) : h.type === "del" ? (
          <div
            key={i}
            className="-mx-1 rounded bg-red-50/70 px-1.5 py-1 text-neutral-400 [&_p]:line-through [&_p]:decoration-red-300 [&_p]:text-neutral-400 [&_li]:line-through [&_li]:decoration-red-300 [&_li]:text-neutral-400"
          >
            <MarkdownView content={h.text} figureMap={figureMap} />
          </div>
        ) : (
          <div key={i}>
            <MarkdownView content={h.text} figureMap={figureMap} />
          </div>
        ),
      )}
    </div>
  );
}

/**
 * 章节产出卡（writer ResultDiff 同壳，正文走 Markdown 渲染），口径与版本图谱一致：
 * 头部 ±/字数 = 版本链行的整篇 MD 统计（meta.docEdit 盖章）；展开对比 = 该版整篇 MD 块级 diff
 * （?versionId= 异步拉取，未变块折叠，同图谱详情）；正文 = 该版全文。
 * 旧消息 meta 没盖章时回退本章口径（prev/next 章内 diff + 章内字数）。
 */
export function ChapterResultDiff({
  docEdit,
  figureMap,
}: {
  docEdit: { prev: string; next: string; versionId?: number; additions?: number; deletions?: number; words?: number };
  figureMap: FigureMap;
}) {
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<VersionDetail | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const versionId = docEdit.versionId;

  // 展开时按 versionId 拉版本详情（失败回退章内 diff，不重试）
  useEffect(() => {
    if (!open || !versionId || detail || loadFailed) return;
    let alive = true;
    (async () => {
      try {
        const res = await fetch(`/api/learn/versions?versionId=${versionId}`);
        const j = (await res.json()) as { ok?: boolean; blocks?: VersionDetail["blocks"]; md?: string };
        if (alive && j.ok && j.blocks && j.md != null) setDetail({ blocks: j.blocks, md: j.md });
        else if (alive) setLoadFailed(true);
      } catch {
        if (alive) setLoadFailed(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, [open, versionId, detail, loadFailed]);

  // 旧数据回退口径：本章块级 diff 的块数与章内字数
  const chapterBlocks = useMemo(() => diffMdBlocks(docEdit.prev, docEdit.next), [docEdit.prev, docEdit.next]);
  const stats = {
    add: docEdit.additions ?? chapterBlocks.filter((b) => b.type === "add").length,
    del: docEdit.deletions ?? chapterBlocks.filter((b) => b.type === "del").length,
    words: docEdit.words ?? mdWords(docEdit.next),
  };
  const showMd = versionId != null && detail !== null;
  const blocks = showMd ? detail.blocks : chapterBlocks;

  return (
    <ResultCard
      label="正文"
      add={stats.add}
      del={stats.del}
      words={stats.words}
      open={open}
      onToggle={() => setOpen((v) => !v)}
      diffView={
        versionId != null && !showMd && !loadFailed ? (
          <p className="py-3 text-center text-[12px] text-neutral-400">详情载入中…</p>
        ) : (
          <DiffBlocksView blocks={blocks} figureMap={figureMap} />
        )
      }
      fullView={
        <div className="[&_strong]:font-semibold">
          <MarkdownView content={showMd ? detail.md : docEdit.next} figureMap={figureMap} />
        </div>
      }
    />
  );
}
