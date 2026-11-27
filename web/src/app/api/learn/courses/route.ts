import fs from "node:fs/promises";
import path from "node:path";

import { NextResponse } from "next/server";

import { dataProfile } from "@/lib/data-profile";
import { COURSEWARE_EXTS, STRUCTURED_EXTS } from "@/lib/courseware/ingest";
import { convertDocxToMarkdown } from "@/lib/courseware/docx";
import { sanitizeDiskName, uniqueName } from "@/lib/files/unique-name";
import { figureRefs, parseChapters, parseMdTitle } from "@/features/courses/md";
import { recordUploadedCourseVersion } from "@/features/courses/versions";
import { prisma } from "@/lib/prisma";

const MAX_SIZE = 100 * 1024 * 1024;
const FIGURE_EXTS = new Set(["png", "jpg", "jpeg", "webp", "gif", "svg"]);
const REJECT_HINT = "暂不支持该格式，请转存为 PDF / PPTX / DOCX / MD";

const extOf = (f: File) => (/\.([a-z0-9]+)$/i.exec(f.name)?.[1] ?? "").toLowerCase();
const baseName = (f: File) => f.name.split(/[\\/]/).pop() ?? f.name;

/**
 * 由复习资料建课。两个入口按 mode 区分（upload.tsx）：
 * - mode=summary（上传复习资料）：首个结构化文档作正文开课（图片只在被正文引用时登记），其余文档与课件登记为课件行；
 * - mode=courseware（上传课件）：全部文件（含 MD / DOCX）都只登记为课件行，建空文档课程，不弹合并、不触发任何生成。
 * 同批重名文件依次拿到 ` (2)`、` (3)`；白名单外 / 未引用的文件进 ignored 清单返回；失败时清理已建课程与磁盘目录。
 */
export async function POST(request: Request) {
  const form = await request.formData();
  const mode = form.get("mode") === "courseware" ? "courseware" : "summary";
  const files = form.getAll("files").filter((f): f is File => f instanceof File);

  const ignored: { name: string; reason: string }[] = [];
  for (const f of files) {
    const ext = extOf(f);
    if (!COURSEWARE_EXTS.has(ext) && !FIGURE_EXTS.has(ext)) {
      ignored.push({ name: f.name, reason: ext ? `${ext.toUpperCase()} ${REJECT_HINT}` : REJECT_HINT });
    } else if (f.size > MAX_SIZE) {
      ignored.push({ name: f.name, reason: "超过 100MB" });
    }
  }
  const usable = files.filter((f) => f.size <= MAX_SIZE && (COURSEWARE_EXTS.has(extOf(f)) || FIGURE_EXTS.has(extOf(f))));
  const docs = usable.filter((f) => STRUCTURED_EXTS.has(extOf(f)));
  const courseware = usable.filter((f) => COURSEWARE_EXTS.has(extOf(f)));
  if (!courseware.length) {
    return NextResponse.json(
      { ok: false, error: "请选择复习文档（MD / DOCX）或课件（PDF / PPTX）", ignored },
      { status: 400 },
    );
  }
  // 主文档只在「上传复习资料」入口存在；课件入口全部登记为课件行
  const mainDoc = mode === "summary" ? docs[0] : undefined;

  let courseId: number | null = null;
  let dir: string | null = null;
  try {
    let mdText = "";
    let convImages: { name: string; ext: string; buf: Buffer }[] = [];
    if (mainDoc) {
      if (/\.(docx|docm)$/i.test(mainDoc.name)) {
        const base = mainDoc.name.replace(/\.[^.]+$/, "").replace(/[\\/:*?"<>|]/g, "_").trim().slice(0, 24) || "文档";
        const conv = await convertDocxToMarkdown(Buffer.from(await mainDoc.arrayBuffer()), base);
        mdText = conv.md;
        convImages = conv.images;
      } else {
        mdText = await mainDoc.text();
      }
    }
    const chapters = mdText ? parseChapters(mdText) : [];
    if (mdText && !chapters.length) {
      return NextResponse.json(
        { ok: false, error: "没有解析到章节：MD 里需要用 ## 二级标题分章，Word 需用标题样式" },
        { status: 400 },
      );
    }

    const name = mainDoc
      ? (parseMdTitle(mdText) ?? mainDoc.name.replace(/\.[^.]+$/i, "")).slice(0, 80)
      : baseName(courseware[0]).replace(/\.[^.]+$/, "").trim().slice(0, 80) || "未命名课程";
    const course = await prisma.$transaction(async (tx) => {
      const created = await tx.learnCourse.create({ data: { name, md: mdText } });
      if (chapters.length) {
        await tx.learnChapter.createMany({
          data: chapters.map((c, i) => ({ courseId: created.id, title: c.title.slice(0, 120), order: i, content: c.content })),
        });
      }
      // 直接上传正文：建课即记上传首版；纯课件建课没有正文，等首次并入再成为版本 1
      if (mainDoc) {
        await recordUploadedCourseVersion(tx, { courseId: created.id, md: mdText, chapterHint: baseName(mainDoc) });
      }
      return created;
    });
    courseId = course.id;

    dir = path.join(dataProfile.uploadRoot, "learn", String(course.id));
    await fs.mkdir(dir, { recursive: true });
    let seq = 0;
    /** 本批已占用的名字：正文插图名是引用键不能改，课件行重名依次加 (2)、(3) */
    const taken = new Set<string>();
    const save = async (data: { name: string; ext: string; buf: Buffer; kind: "courseware" | "figure" }) => {
      const diskName = `${Date.now()}_${seq++}_${sanitizeDiskName(data.name)}`;
      await fs.writeFile(path.join(dir!, diskName), data.buf);
      return prisma.learnFile.create({
        data: {
          courseId: course.id,
          name: data.name,
          ext: data.ext,
          size: data.buf.length,
          storedPath: `learn/${course.id}/${diskName}`,
          kind: data.kind,
        },
      });
    };

    // 插图：一张图进库的唯一理由是正文引用了它；未引用的进 ignored 清单
    const refs = figureRefs(mdText);
    for (const im of convImages) {
      const key = im.name.toLowerCase();
      if (!refs.has(key) || taken.has(key)) continue;
      taken.add(key);
      await save({ ...im, kind: "figure" });
    }
    for (const f of usable) {
      if (!FIGURE_EXTS.has(extOf(f))) continue;
      const key = baseName(f).toLowerCase();
      if (mdText && refs.has(key) && !taken.has(key)) {
        taken.add(key);
        await save({ name: baseName(f), ext: extOf(f), buf: Buffer.from(await f.arrayBuffer()), kind: "figure" });
      } else {
        ignored.push({ name: f.name, reason: "图片未被正文引用，已跳过" });
      }
    }

    // 其余结构化文档与页面型课件 → 课件行（点「生成」才解析）
    for (const f of usable) {
      if (f === mainDoc || !COURSEWARE_EXTS.has(extOf(f))) continue;
      const finalName = uniqueName(baseName(f), taken);
      taken.add(finalName.toLowerCase());
      await save({ name: finalName, ext: extOf(f), buf: Buffer.from(await f.arrayBuffer()), kind: "courseware" });
    }

    return NextResponse.json({ ok: true, id: course.id, chapters: chapters.length, ignored });
  } catch (e) {
    // 建课失败：已建的课程行（级联）与本课程的磁盘目录一并清掉，不留半成品
    if (courseId != null) await prisma.learnCourse.delete({ where: { id: courseId } }).catch(() => null);
    if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => null);
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "建课失败" },
      { status: 500 },
    );
  }
}
