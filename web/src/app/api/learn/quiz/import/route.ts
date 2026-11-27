import { NextResponse } from "next/server";

import { fail } from "@/features/courses/quiz/server/api";
import { extractImportFiles, parseImportDrafts } from "@/features/courses/quiz/server/generate";
import { prisma } from "@/lib/prisma";

const MAX_FILE = 40 * 1024 * 1024;
const MAX_FILES = 8;

export async function POST(request: Request) {
  const form = await request.formData().catch(() => null);
  if (!form) return fail("请求格式不正确");
  const courseId = Number(form.get("courseId"));
  if (!Number.isInteger(courseId)) return fail("缺少 courseId");

  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  const pasted = typeof form.get("text") === "string" ? String(form.get("text")) : "";
  if (!files.length && !pasted.trim()) return fail("先放文件或粘贴文本");
  if (files.length > MAX_FILES) return fail(`一次最多 ${MAX_FILES} 个文件`);
  for (const file of files) {
    if (file.size > MAX_FILE) return fail(`${file.name} 超过 40MB`);
  }

  try {
    const extracted = files.length
      ? await extractImportFiles(
          await Promise.all(files.map(async (f) => ({ name: f.name, buf: Buffer.from(await f.arrayBuffer()) }))),
        )
      : [];
    const failed = extracted.filter((f) => f.error);
    const text = [pasted.trim(), ...extracted.map((f) => f.text.trim())].filter(Boolean).join("\n\n---\n\n");
    if (!text) {
      return fail(failed.map((f) => `${f.name}：${f.error}`).join("；") || "没有可整理的文字");
    }

    const parsed = await parseImportDrafts({ courseId, text });
    const chapters = await prisma.learnChapter.findMany({
      where: { courseId },
      orderBy: { order: "asc" },
      select: { id: true, title: true },
    });
    const byTitle = new Map(chapters.map((c) => [c.title, c.id]));
    const groups = new Map<string, number>();
    for (const draft of parsed.drafts) groups.set(draft.chapterTitle, (groups.get(draft.chapterTitle) ?? 0) + 1);

    return NextResponse.json({
      ok: true,
      draft: {
        files: [...files.map((f) => f.name), ...(pasted.trim() ? ["粘贴文本"] : [])],
        chapters: [...groups.entries()].map(([title, questionCount]) => ({
          title: title || "未分章",
          questionCount,
          chapterId: title ? (byTitle.get(title) ?? null) : null,
        })),
        questions: parsed.drafts,
      },
      skippedFiles: failed.map((f) => ({ name: f.name, error: f.error })),
      truncated: parsed.truncated,
      errors: parsed.errors.slice(0, 6),
    });
  } catch (e) {
    return fail(e, 500);
  }
}