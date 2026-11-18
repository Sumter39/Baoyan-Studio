import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";
import { dataProfile } from "@/lib/data-profile";
import { parseChapters, parseMdTitle } from "@/features/courses/learn-md";
import { prisma } from "@/lib/prisma";

const MAX_SIZE = 50 * 1024 * 1024;
const FIGURE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg"]);

const sanitizeDiskName = (name: string) =>
  name.replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 80) || "file";

/** 由复习资料建课：一个 .md 开课（章节按标题解析），随行的图片按文件名登记为插图 */
export async function POST(request: Request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  const mdFile = files.find((f) => /\.md$/i.test(f.name));
  if (!mdFile) {
    return NextResponse.json({ ok: false, error: "请选择复习资料（.md）" }, { status: 400 });
  }
  if (mdFile.size > MAX_SIZE) {
    return NextResponse.json({ ok: false, error: "文件超过 50MB" }, { status: 413 });
  }

  try {
    const md = await mdFile.text();
    const chapters = parseChapters(md);
    if (chapters.length === 0) {
      return NextResponse.json(
        { ok: false, error: "没有解析到章节：MD 里需要用 ## 二级标题分章" },
        { status: 400 },
      );
    }

    const name = (parseMdTitle(md) ?? mdFile.name.replace(/\.md$/i, "")).slice(0, 80);
    const course = await prisma.learnCourse.create({ data: { name, md } });
    await prisma.learnChapter.createMany({
      data: chapters.map((c, i) => ({
        courseId: course.id,
        title: c.title.slice(0, 120),
        order: i,
        content: c.content,
      })),
    });

    // MD 引用的插图随上传一起落库（渲染时按文件名匹配）；不属于本次建课的文件一律拒绝
    const dir = path.join(dataProfile.uploadRoot, "learn", String(course.id));
    await fs.mkdir(dir, { recursive: true });
    for (const f of files) {
      if (f === mdFile) continue;
      const ext = (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? "").toLowerCase();
      if (!FIGURE_EXTS.has(ext)) continue;
      if (f.size > MAX_SIZE) continue;
      const buf = Buffer.from(await f.arrayBuffer());
      const diskName = `${Date.now()}_${sanitizeDiskName(f.name)}`;
      await fs.writeFile(path.join(dir, diskName), buf);
      await prisma.learnFile.create({
        data: {
          courseId: course.id,
          name: f.name.split(/[\\/]/).pop() ?? f.name,
          ext,
          size: buf.length,
          storedPath: `learn/${course.id}/${diskName}`,
          kind: "figure",
        },
      });
    }

    return NextResponse.json({ ok: true, id: course.id, chapters: chapters.length });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "建课失败" },
      { status: 500 },
    );
  }
}
