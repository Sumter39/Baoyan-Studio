import { streamText, type ModelMessage } from "ai";
import { NextResponse } from "next/server";
import { modelForFeature } from "@/lib/ai";
import { recordAiUsage } from "@/lib/ai/usage";
import { prisma } from "@/lib/prisma";

/** 章节辅助对话：回答以本章复习资料为主要依据，正文纯文本流下发 */
export async function POST(request: Request) {
  const body = (await request.json().catch(() => null)) as
    | { chapterId?: number; message?: string }
    | null;
  const chapterId = Number(body?.chapterId);
  const message = (body?.message ?? "").trim();
  if (!Number.isInteger(chapterId) || !message) {
    return NextResponse.json({ ok: false, error: "参数缺失" }, { status: 400 });
  }

  const chapter = await prisma.learnChapter.findUnique({
    where: { id: chapterId },
    include: { course: { select: { name: true } } },
  });
  if (!chapter) {
    return NextResponse.json({ ok: false, error: "章节不存在" }, { status: 404 });
  }

  const mf = await modelForFeature("course-chat");
  if (!mf) {
    return NextResponse.json(
      { ok: false, error: "课程问答还没有分配模型，请到 AI 中心「模型指派」设置" },
      { status: 400 },
    );
  }

  // 取最近 12 条做上下文（升序取尾），再落本次用户消息
  const recent = await prisma.learnChatMessage.findMany({
    where: { chapterId },
    orderBy: { id: "desc" },
    take: 12,
  });
  recent.reverse();
  await prisma.learnChatMessage.create({
    data: { courseId: chapter.courseId, chapterId, role: "user", content: message },
  });

  const instructions = [
    `你是《${chapter.course.name}》这门课的课程助教，正在辅助学习者复习章节「${chapter.title}」。`,
    "回答以本章资料为主要依据；资料没覆盖但回答必需的常识可以补充，开头注明「资料外」。公式一律用 LaTeX（行内 $...$，独立公式 $$...$$）。",
    "回答简短直接、分点给结论，不写客套话，不复述资料原文。",
    "",
    "=== 本章资料 ===",
    chapter.content,
  ].join("\n");

  const messages: ModelMessage[] = [...recent, { role: "user", content: message }].map((m) => ({
    role: m.role === "assistant" ? ("assistant" as const) : ("user" as const),
    content: m.content,
  }));

  const { id: modelId, model } = mf;
  const start = Date.now();
  const result = streamText({ model, instructions, messages });

  const encoder = new TextEncoder();
  let acc = "";
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for await (const delta of result.textStream) {
          acc += delta;
          controller.enqueue(encoder.encode(delta));
        }
      } catch {
        // 模型中断/异常：把已生成的部分落库，通知客户端重试
        controller.enqueue(encoder.encode("\n\n[生成中断，请重试]"));
      } finally {
        if (acc.trim()) {
          await prisma.learnChatMessage.create({
            data: { courseId: chapter.courseId, chapterId, role: "assistant", content: acc },
          });
        }
        try {
          const usage = await result.usage;
          await recordAiUsage({
            feature: "course-chat",
            model: modelId,
            usage,
            durationMs: Date.now() - start,
            meta: { chapterId },
          });
        } catch {
          // 用量记录失败不影响本次回答
        }
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
