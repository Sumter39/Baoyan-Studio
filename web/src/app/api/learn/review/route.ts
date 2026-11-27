import { NextResponse } from "next/server";

import { modelForFeature } from "@/lib/ai";
import { agentRunConflict } from "@/lib/ai/agent/stream";
import { encodeSseFrame } from "@/lib/ai/agent/protocol";
import {
  beginCommit,
  broadcastFrame,
  endRun,
  getRun,
  startRun,
  updateRun,
  type ReviewRunProjection,
  type RunFrame,
} from "@/lib/ai/agent/runs";
import { COURSEWARE_EXTS } from "@/lib/courseware/ingest";
import { runReviewBatch, type ReviewFrame } from "@/features/courses/server/review-pipeline";
import { prisma } from "@/lib/prisma";

export const maxDuration = 300;

type DoneFrame = {
  type: "done";
  stopped: boolean;
  committed: boolean;
  results: ReviewRunProjection["results"];
  warnings?: string[];
  generatedAt?: string;
  versionId?: number | null;
};
type ErrorFrame = { type: "error"; message: string };

/**
 * 课件批量生成复习文档：POST { courseId, fileIds } 即 SSE（帧协议同 protocol.ts）。key=`course-review:<courseId>`，
 * 运行注册表挂 /api/ai/runs 与 /api/ai/runs/stream——发起窗口收自己的流，其他窗口照常观战续看。
 * 显式停止走 POST /api/ai/runs?key=…（单用户：发起 / 观战窗口均可），提交开始后不可停止。发帧与快照投影在同一步完成，观战 catchup 直接重建流程状态。
 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as { courseId?: unknown; fileIds?: unknown } | null;
  const courseId = Number(body?.courseId);
  const rawIds = Array.isArray(body?.fileIds) ? (body!.fileIds as unknown[]) : [];
  const fileIds = [...new Set(rawIds.map(Number))];
  if (!Number.isInteger(courseId) || !fileIds.length || fileIds.some((id) => !Number.isInteger(id))) {
    return NextResponse.json({ ok: false, error: rawIds.length ? "参数缺失" : "请选择要生成的课件" }, { status: 400 });
  }
  // 整批先校验：有一个不属于本课程 / 不是课件行，整批拒绝
  const rows = await prisma.learnFile.findMany({ where: { id: { in: fileIds }, courseId, kind: "courseware" } });
  if (rows.length !== fileIds.length) {
    return NextResponse.json({ ok: false, error: "课件不存在" }, { status: 404 });
  }
  if (rows.some((r) => !COURSEWARE_EXTS.has(r.ext.toLowerCase()))) {
    return NextResponse.json({ ok: false, error: "暂不支持该格式，请转存为 PDF / PPTX / DOCX / MD" }, { status: 400 });
  }
  const mf = await modelForFeature("course-review");
  if (!mf) {
    return NextResponse.json(
      { ok: false, error: "课件生成还没有分配模型，请到 AI 中心「模型指派」设置" },
      { status: 400 },
    );
  }
  const key = `course-review:${courseId}`;
  const conflict = agentRunConflict(key);
  if (conflict) return conflict;

  const ctrl = new AbortController();
  const label = rows.length === 1 ? rows[0].name : `${rows.length} 个课件`;
  startRun(
    {
      key,
      feature: "course-review",
      label,
      phase: "running",
      thought: "",
      carriedSegs: [],
      segMs: null,
      text: "",
      frames: [],
      artifact: null,
      ctrl,
    },
  );

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let frames: RunFrame[] = [];
      const review: ReviewRunProjection = { fileIds: [], results: [] };
      const enqueue = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(encodeSseFrame(payload)));
        } catch {
          // 发起端断开：运行继续，观战端可接手
        }
      };
      const upsertResult = (r: ReviewRunProjection["results"][number]) => {
        const i = review.results.findIndex((x) => x.fileId === r.fileId);
        if (i >= 0) review.results[i] = r;
        else review.results.push(r);
      };
      const send = (f: ReviewFrame | DoneFrame | ErrorFrame) => {
        // 先同步进快照（观战 catchup 用），再广播给观战端；发起窗口走本地流
        const patch: Record<string, unknown> = {};
        // 自定义帧以 type 作工具名记进 frames：快照里的 frames 就是完整有序的事件日志，观战端按序重放即可重建状态
        const custom = f.type === "batch_start" || f.type === "progress" || f.type === "file_complete" || f.type === "file_error" || f.type === "figures";
        if (f.type === "tool" || custom) {
          // 自定义帧的载荷 = 帧体去掉 type
          const data = { ...f } as Record<string, unknown>;
          delete data.type;
          frames = [
            ...frames,
            {
              phase: f.type === "tool" ? f.phase : "result",
              name: f.type === "tool" ? f.name : f.type,
              detail: f.type === "tool" ? f.detail : undefined,
              data: f.type === "tool" ? f.data : data,
              at: new Date().toISOString(),
            },
          ];
          patch.frames = frames;
        }
        switch (f.type) {
          case "tool":
            if (f.name === "batch_commit") review.committed = f.phase === "result";
            break;
          case "artifact":
            patch.artifact = f.content;
            break;
          case "artifact-delta":
            // 直播增量拼进快照 artifact（观战 catchup 据此重建含半节正文）；不进 frames，重放走整份 artifact，避免逐 token 帧把快照撑爆
            patch.artifact = (getRun(key)?.artifact ?? "") + f.delta;
            break;
          case "batch_start":
            review.fileIds = f.fileIds;
            break;
          case "progress":
            review.progress = { stage: f.stage, completed: f.completed, total: f.total };
            break;
          case "file_complete":
            upsertResult({ fileId: f.fileId, ok: true, sections: f.sections, figures: f.figures });
            break;
          case "file_error":
            upsertResult({ fileId: f.fileId, ok: false, sections: 0, figures: 0, error: f.message });
            break;
          case "done":
            review.stopped = f.stopped;
            review.committed = f.committed;
            review.results = f.results;
            break;
          default:
            break;
        }
        if (f.type !== "artifact" && f.type !== "artifact-delta") patch.review = { ...review, progress: review.progress, results: [...review.results] };
        updateRun(key, patch);
        broadcastFrame(key, f);
        enqueue(f);
      };
      // 私有起手帧：不进快照、不广播
      enqueue({ type: "review_start", fileIds });      try {
        const result = await runReviewBatch({
          courseId,
          fileIds,
          model: mf,
          signal: ctrl.signal,
          onFrame: send,
          beginCommit: () => beginCommit(key),
        });
        if (result.kind === "stopped") {
          endRun(key, "stopped", { review: { ...review, stopped: true, committed: false } });
          send({ type: "done", stopped: true, committed: false, results: review.results });
          return;
        }
        endRun(key, "done", { review: { ...review, committed: result.committed } });
        send({
          type: "done",
          stopped: false,
          committed: result.committed,
          results: result.results,
          warnings: result.warnings,
          generatedAt: result.generatedAt,
          versionId: result.versionId ?? null,
        });
      } catch (e) {
        const message = e instanceof Error ? e.message : "生成失败";
        console.error(`[review] courseId=${courseId} fileIds=${fileIds.join(",")} 失败:`, e);
        endRun(key, "error", { review: { ...review, committed: false } });
        send({ type: "error", message });
        send({ type: "done", stopped: ctrl.signal.aborted, committed: false, results: review.results });
      } finally {
        controller.close();
      }
    },
  });
  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      // 反向代理层防缓冲（dev 本机无效，前置 nginx 时生效）
      "X-Accel-Buffering": "no",
    },
  });
}
