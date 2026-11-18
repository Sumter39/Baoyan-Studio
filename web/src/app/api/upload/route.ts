import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { replaceSource, uploadAsGroup } from "@/lib/files";
import { UPLOAD_FOLDER } from "@/lib/files/folders";

const MAX_SIZE = 50 * 1024 * 1024;

export async function POST(request: Request) {
  const form = await request.formData();
  const files = form.getAll("files").filter((f): f is File => f instanceof File);
  const folder = ((form.get("folder") as string | null) ?? "").trim() || UPLOAD_FOLDER;
  const replaceId = Number(form.get("replaceSourceId") ?? 0);

  if (files.length === 0) {
    return NextResponse.json({ ok: false, error: "没有收到文件" }, { status: 400 });
  }

  try {
    // 覆盖更新：替换组内源文件，派生文件标记已过期
    if (replaceId) {
      const file = files[0];
      if (file.size > MAX_SIZE) {
        return NextResponse.json({ ok: false, error: `${file.name} 超过 50MB` }, { status: 413 });
      }
      const source = await prisma.material.findFirst({
        where: { id: replaceId, kind: "source" },
      });
      if (!source) {
        return NextResponse.json({ ok: false, error: "源文件不存在" }, { status: 404 });
      }
      const { hash } = await replaceSource(source.category, source.group, file);
      return NextResponse.json({ ok: true, replaced: true, group: source.group, hash });
    }

    // 多选上传：每个文件各自新建一个组；单个失败不影响其余
    const failed: { name: string; error: string }[] = [];
    const groups: string[] = [];
    const created: { id: number; name: string }[] = [];
    for (const file of files) {
      try {
        if (file.size > MAX_SIZE) throw new Error("超过 50MB");
        const { group } = await uploadAsGroup(folder, file);
        groups.push(group);
        const row = await prisma.material.findFirst({
          where: { group, kind: "source" },
          select: { id: true, name: true },
        });
        if (row) created.push(row);
      } catch (e) {
        failed.push({
          name: file.name,
          error: e instanceof Error ? e.message : "上传失败",
        });
      }
    }
    if (groups.length === 0) {
      return NextResponse.json(
        { ok: false, error: failed.map((f) => `${f.name}：${f.error}`).join("；") },
        { status: 500 },
      );
    }
    return NextResponse.json({ ok: true, count: groups.length, failed, files: created });
  } catch (e) {
    return NextResponse.json(
      { ok: false, error: e instanceof Error ? e.message : "上传失败" },
      { status: 500 },
    );
  }
}
