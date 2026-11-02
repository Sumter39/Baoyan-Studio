import "server-only";

import { prisma } from "@/lib/prisma";
import { deriveGroup } from "@/lib/files";

/** 生成任务状态。done / error 保留一段时间供前端取结果，之后清掉 */
export type DeriveJobState = "queued" | "running" | "done" | "error";

export type DeriveJob = {
  sourceId: number;
  group: string;
  state: DeriveJobState;
  pct: number;
  cap: number;
  label: string;
  pdf?: boolean;
  images?: number;
  error?: string;
  startedAt: number;
  finishedAt?: number;
  /** convert = Word 转换中（没有任何真实进度，前端只显示阶段文案）；
   *  images = 出图（按页推进，可给「第几页 / 共几页」） */
  phase?: "convert" | "images";
  pageDone?: number;
  pageTotal?: number;
  imageBase?: number;
};

/** 同时在跑的任务数上限。转换阶段由 Word 锁串行，这里限制的是整体并发 */
const MAX_ACTIVE = 3;
/** 完成的任务保留时长（前端靠轮询取结果） */
const KEEP_DONE_MS = 60_000;

/**
 * 任务表挂在 globalThis：dev 热更新会重新执行模块，普通模块级变量会被重置，
 * 挂到全局对象上任务才不会因为改代码而丢失。
 */
const g = globalThis as unknown as {
  __deriveJobs?: Map<number, DeriveJob>;
  __deriveQueue?: number[];
};

const jobs = (g.__deriveJobs ??= new Map<number, DeriveJob>());
const queue = (g.__deriveQueue ??= []);

export function listJobs(): DeriveJob[] {
  return [...jobs.values()];
}

export function getJob(sourceId: number): DeriveJob | undefined {
  return jobs.get(sourceId);
}

function activeCount() {
  let n = 0;
  for (const j of jobs.values()) if (j.state === "running") n += 1;
  return n;
}

/** 队列推进：有空位就取下一个 */
function pump() {
  while (activeCount() < MAX_ACTIVE && queue.length > 0) {
    const id = queue.shift()!;
    const job = jobs.get(id);
    if (!job || job.state !== "queued") continue;
    void run(id);
  }
}

async function run(sourceId: number) {
  const job = jobs.get(sourceId);
  if (!job) return;
  job.state = "running";
  job.label = "正在准备…";

  try {
    const source = await prisma.material.findFirst({
      where: { id: sourceId, kind: "source" },
    });
    if (!source) throw new Error("源文件不存在");

    const ext = (source.ext || "").toLowerCase();
    const isWord = ext === "doc" || ext === "docx";

    // Word 转换阶段没有任何真实进度可用（COM 不回调），只标记阶段让前端换文案；
    // label 也一并改掉，这样即便浏览器还在跑旧版前端也不会显示「正在准备…」
    if (isWord) {
      job.phase = "convert";
      job.label = "正在转换 PDF…";
    }

    const result = await deriveGroup(source.category, source.group, source.hash, (pct, cap, label, extra) => {
      job.pct = Math.max(job.pct, pct);
      job.cap = Math.max(cap, job.pct);
      job.label = label;
      // 带上 base 说明已进入出图阶段，可以给「第几页 / 共几页」
      if (extra?.base !== undefined) {
        job.phase = "images";
        job.imageBase = extra.base;
        job.pageDone = extra.page ?? 0;
        job.pageTotal = extra.total ?? 0;
      }
    });

    if (result.error) throw new Error(result.error);
    job.state = "done";
    job.pdf = result.pdf;
    job.images = result.images;
    job.pct = 100;
    job.cap = 100;
    job.label = "已完成";
  } catch (e) {
    job.state = "error";
    job.error = e instanceof Error ? e.message : "生成失败";
  } finally {
    job.finishedAt = Date.now();
    setTimeout(() => {
      // 只清自己这一条，避免误删同 id 的新一轮任务
      if (jobs.get(sourceId) === job) jobs.delete(sourceId);
    }, KEEP_DONE_MS).unref?.();
    pump();
  }
}

/** 发起生成；同一组已在排队或生成中时直接返回现有任务 */
export function startDerive(sourceId: number, group: string): DeriveJob {
  const existing = jobs.get(sourceId);
  if (existing && (existing.state === "queued" || existing.state === "running")) {
    return existing;
  }

  const job: DeriveJob = {
    sourceId,
    group,
    state: "queued",
    pct: 3,
    cap: 60,
    label: activeCount() < MAX_ACTIVE ? "正在准备…" : "排队中…",
    startedAt: Date.now(),
  };
  jobs.set(sourceId, job);
  queue.push(sourceId);
  pump();
  return job;
}

/** 排队中任务的位置（1 起），非排队返回 0 */
export function queuePosition(sourceId: number): number {
  const idx = queue.indexOf(sourceId);
  return idx < 0 ? 0 : idx + 1;
}
