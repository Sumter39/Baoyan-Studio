import { generateText, tool } from "ai";
import { NextResponse } from "next/server";
import { z } from "zod";
import { modelForFeature } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai/usage";
import { AI_PROMPTS, renderPrompt } from "@/lib/ai/prompts";
import { splitQuoted } from "@/lib/mail-quote";
import { prisma } from "@/lib/prisma";

const RECRUITING = ["明确招生", "名额未知", "名额已满", "不招生"] as const;
const STAGES = ["待联系", "已发信", "待确认", "已接受", "已婉拒"] as const;

/** 每个字段一个建议：to = 新值（无依据为 null），evidence = 来信原文依据 */
const ChangeSchema = z.object({
  to: z.string().nullable(),
  evidence: z.string().default(""),
});

const ExtractSchema = z.object({
  title: ChangeSchema.nullable(),
  field: ChangeSchema.nullable(),
  recruiting: z
    .object({ to: z.enum(RECRUITING).nullable(), evidence: z.string().default("") })
    .nullable(),
  stage: z
    .object({ to: z.enum(STAGES).nullable(), evidence: z.string().default("") })
    .nullable(),
  note: z.string().default(""),
});

/** 单封正文截断长度，防超长附件邮件撑爆上下文 */
const BODY_LIMIT = 1600;
/** 作为背景带上（仅作上下文，不必重新提取）的最近已分析回信数量 */
const CONTEXT_MAILS = 3;

/** 备注行规范：[类型] 内容；模型漏方括号前缀时补「其他」 */
function normalizeNote(note: string): string[] {
  return note
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => (/^\[[^\]]+\]/.test(l) ? l : `[其他] ${l}`))
    .slice(0, 5);
}

/** 单个导师的分析：LLM 抽取 → 组装/合并草稿 → 标记来信已分析 */
const analyzeAdvisor = async (
  advisorId: number,
  group: Awaited<ReturnType<typeof fetchMails>>,
  modelId: string,
  model: NonNullable<Awaited<ReturnType<typeof modelForFeature>>>["model"],
): Promise<{ kind: "new" | "merged" | "noop"; name: string; error?: string; mails: number }> => {
  const advisor = group[0].advisor;
  // 只分析未分析来信（默认全量不设上限）；已分析的最近几封仅作背景，不参与提取
  const picked = group.filter((m) => !m.aiAnalyzedAt);
  if (picked.length === 0) {
    return { kind: "noop", name: advisor.name, mails: 0 };
  }
  const fmt = (m: (typeof group)[number]) => {
    const d = m.sentAt.toISOString().slice(0, 10);
    // 回复底部嵌的原文引用切掉：同一段话在线程里不重复进提示词，截断预算留给真正的新内容
    const main = splitQuoted(m.body).main;
    return `【${d}】主题：${m.subject}\n${main.slice(0, BODY_LIMIT)}`;
  };
  const transcript = picked.map(fmt).join("\n\n---\n\n");
  const context =
    group
      .filter((m) => m.aiAnalyzedAt)
      .slice(-CONTEXT_MAILS)
      .map(fmt)
      .join("\n\n---\n\n") || "（无）";

  try {
    const aiStart = Date.now();
    // SiliconFlow 的 openai-compatible 实现不支持 json_schema 响应格式（structuredOutputs），
    // 结构化抽取走 tool call（toolChoice 强制），可靠性经单测验证
    const result = await generateText({
      model,
      tools: { submit: tool({ inputSchema: ExtractSchema }) },
      toolChoice: "required",
      // 提示词单一事实源在 lib/ai/prompts.ts（AI 中心只读展示）
      prompt: renderPrompt(
        AI_PROMPTS.find((p) => p.id === "advisor-analyze")!.template,
        {
          name: advisor.name,
          school: `${advisor.school || "未填学校"}${advisor.college ? " · " + advisor.college : ""}`,
          title: advisor.title || "（空）",
          field: advisor.field || "（空）",
          recruiting: advisor.recruiting,
          stage: advisor.stage,
          note: advisor.note?.trim() ? advisor.note : "（空）",
          context,
          transcript,
        },
      ),
    });
    await recordAiUsage({
      feature: "advisor-analyze",
      model: modelId,
      usage: result.usage,
      durationMs: Date.now() - aiStart,
      meta: { advisorId, advisor: advisor.name, mails: picked.length },
    });
    const call = result.toolCalls.find((c) => c.toolName === "submit");
    const object = call?.input as z.infer<typeof ExtractSchema> | undefined;
    if (!object) throw new Error("模型未返回结构化结果");

    // 组装字段改动：只保留有新值且与现状不同的字段
    // 模型偶尔把提示词里的「（空）」占位原样抄回来当值，统一按空处理
    const clean = (v: string | null | undefined) => {
      const s = (v ?? "").trim();
      return s && !/^[（(]\s*空\s*[)）]$/.test(s) ? s : "";
    };
    const changes: Record<string, { from: string; to: string; evidence: string }> = {};
    const current: Record<string, string> = {
      title: advisor.title,
      field: advisor.field,
      recruiting: advisor.recruiting,
      stage: advisor.stage,
    };
    for (const key of ["title", "field", "recruiting", "stage"] as const) {
      const c = object[key];
      const to = clean(c?.to);
      if (to && to !== current[key]) {
        changes[key] = { from: current[key], to, evidence: (c?.evidence ?? "").trim() };
      }
    }
    const noteLines = normalizeNote(object.note ?? "");

    // 每位导师只保留一条 pending 草稿：已有则合并（新结论覆盖同字段，备注整块用新分析替换）
    const existing = await prisma.advisorAiDraft.findFirst({
      where: { advisorId, status: "pending" },
      orderBy: { createdAt: "asc" },
    });
    let draftData: { mailIds: string; changes: string; note: string } | null = null;
    if (existing) {
      const oldChanges = JSON.parse(existing.changes) as Record<string, { from: string; to: string; evidence: string }>;
      const mergedChanges = { ...oldChanges, ...changes };
      const mergedNote = noteLines.join("\n");
      const oldMailIds = JSON.parse(existing.mailIds) as number[];
      const mergedMailIds = [...new Set([...oldMailIds, ...picked.map((m) => m.id)])];
      const changed =
        JSON.stringify(mergedChanges) !== existing.changes ||
        mergedNote !== existing.note ||
        JSON.stringify(mergedMailIds) !== existing.mailIds;
      if (changed) {
        draftData = { mailIds: JSON.stringify(mergedMailIds), changes: JSON.stringify(mergedChanges), note: mergedNote };
      }
    } else if (Object.keys(changes).length || noteLines.length) {
      draftData = { mailIds: JSON.stringify(picked.map((m) => m.id)), changes: JSON.stringify(changes), note: noteLines.join("\n") };
    }

    // 没有任何产出就不生成空草稿，但本次分析的来信标记已分析
    await prisma.$transaction([
      prisma.advisorMail.updateMany({
        where: { id: { in: picked.map((m) => m.id) } },
        data: { aiAnalyzedAt: new Date() },
      }),
      ...(draftData
        ? [
            existing
              ? prisma.advisorAiDraft.update({ where: { id: existing.id }, data: draftData })
              : prisma.advisorAiDraft.create({ data: { advisorId, ...draftData } }),
          ]
        : []),
    ]);
    return {
      kind: existing ? (draftData ? "merged" : "noop") : "new",
      name: advisor.name,
      mails: picked.length,
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 160) : String(e);
    console.error(`[ai-analyze] ${advisor.name}#${advisorId}:`, msg);
    return { kind: "noop", name: advisor.name, error: msg, mails: picked.length };
  }
};

async function fetchMails(advisorId?: number) {
  return prisma.advisorMail.findMany({
    where: { direction: "in", ...(advisorId ? { advisorId } : {}) },
    include: { advisor: true },
    orderBy: { sentAt: "asc" },
  });
}

export async function POST(req: Request) {
  // 功能必须先在「模型管理 · 功能指派」里分配模型，没有默认兜底
  const mf = await modelForFeature("advisor-analyze");
  if (!mf) {
    return NextResponse.json(
      { ok: false, error: "「导师来信分析」未分配模型，请到「模型管理 · 功能指派」选择" },
      { status: 400 },
    );
  }
  const { id: modelId, model } = mf;
  const body = (await req.json().catch(() => ({}))) as { advisorId?: number };
  const mails = await fetchMails(body.advisorId);
  if (mails.length === 0) {
    return NextResponse.json({ ok: true, created: 0, merged: 0, failed: 0 });
  }

  // 按导师分组，组内按时间正序（最新回复在最后，权重最高）
  const byAdvisor = new Map<number, typeof mails>();
  for (const m of mails) {
    const list = byAdvisor.get(m.advisorId) ?? [];
    list.push(m);
    byAdvisor.set(m.advisorId, list);
  }
  // 只保留有未分析来信的导师：已分析过的组不重复跑、不占进度
  const groups = [...byAdvisor.entries()].filter(([, g]) => g.some((m) => !m.aiAnalyzedAt));
  const total = groups.length;

  // SSE 流式：每位导师完成即推送进度（done/total），结束推汇总
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (data: unknown) =>
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(data)}\n\n`));
      send({ type: "start", total });

      let created = 0;
      let merged = 0;
      let failed = 0;
      let done = 0;

      // 4 路并发 worker 池：每位导师完成立即推进度
      let index = 0;
      const worker = async () => {
        while (index < groups.length) {
          const [advisorId, group] = groups[index++];
          const r = await analyzeAdvisor(advisorId, group, modelId, model);
          done += 1;
          if (r.kind === "new") created += 1;
          else if (r.kind === "merged") merged += 1;
          else if (r.error) failed += 1;
          send({
            type: "progress",
            done,
            total,
            name: r.name,
            ok: !r.error,
            error: r.error,
            kind: r.kind,
          });
        }
      };
      await Promise.all([worker(), worker(), worker(), worker()]);

      send({ type: "end", created, merged, failed });
      controller.close();
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" },
  });
}

/** 开始分析前的预估依据：历史平均单导师耗时 + 当前有待分析来信的导师数 */
export async function GET() {
  const [agg, mails] = await Promise.all([
    prisma.aiUsage.aggregate({
      where: { feature: "advisor-analyze" },
      _avg: { durationMs: true },
    }),
    prisma.advisorMail.groupBy({
      by: ["advisorId"],
      where: { direction: "in", aiAnalyzedAt: null },
    }),
  ]);
  return NextResponse.json({ ok: true, avgMs: agg._avg.durationMs ?? null, pendingAdvisors: mails.length });
}
