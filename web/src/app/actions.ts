"use server";

import fs from "node:fs/promises";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveStored } from "@/lib/stored-path";

const str = (fd: FormData, key: string, fallback = "") =>
  (fd.get(key) as string | null)?.trim() ?? fallback;

export async function saveProfile(formData: FormData) {
  const data = {
    name: str(formData, "name", "未命名"),
    gender: str(formData, "gender"),
    hometown: str(formData, "hometown"),
    phone: str(formData, "phone"),
    email: str(formData, "email"),
    school: str(formData, "school"),
    college: str(formData, "college"),
    major: str(formData, "major"),
    degree: str(formData, "degree"),
    enrollYear: str(formData, "enrollYear"),
    gpa: str(formData, "gpa"),
    gpaScale: str(formData, "gpaScale"),
    rank: str(formData, "rank"),
    rankTotal: str(formData, "rankTotal"),
    rankAll: str(formData, "rankAll"),
    rankAllTotal: str(formData, "rankAllTotal"),
    cet4: str(formData, "cet4"),
    cet6: str(formData, "cet6"),
    politicalStatus: str(formData, "politicalStatus"),
    ethnicity: str(formData, "ethnicity"),
    birthDate: str(formData, "birthDate"),
    graduationYear: str(formData, "graduationYear"),
    ielts: str(formData, "ielts"),
    toefl: str(formData, "toefl"),
    gre: str(formData, "gre"),
    archiveRegion: str(formData, "archiveRegion"),
    archiveUnit: str(formData, "archiveUnit"),
    archiveUnitAddress: str(formData, "archiveUnitAddress"),
    archiveUnitZip: str(formData, "archiveUnitZip"),
    householdRegion: str(formData, "householdRegion"),
    householdAddress: str(formData, "householdAddress"),
    mailingAddress: str(formData, "mailingAddress"),
    mailingAddressZip: str(formData, "mailingAddressZip"),
    family: (() => {
      try {
        const raw = JSON.parse(str(formData, "family", "[]"));
        if (!Array.isArray(raw)) return "[]";
        const rows = raw
          .map((r) => ({
            name: String(r?.name ?? "").trim(),
            relation: String(r?.relation ?? "").trim(),
            phone: String(r?.phone ?? "").trim(),
            address: String(r?.address ?? "").trim(),
          }))
          .filter((r) => r.name || r.relation || r.phone || r.address);
        return JSON.stringify(rows);
      } catch {
        return "[]";
      }
    })(),
    studyWork: (() => {
      try {
        const raw = JSON.parse(str(formData, "studyWork", "[]"));
        if (!Array.isArray(raw)) return "[]";
        const rows = raw
          .map((r) => ({
            start: String(r?.start ?? "").trim(),
            end: String(r?.end ?? "").trim(),
            org: String(r?.org ?? "").trim(),
            role: String(r?.role ?? "").trim(),
          }))
          .filter((r) => r.start || r.end || r.org || r.role);
        return JSON.stringify(rows);
      } catch {
        return "[]";
      }
    })(),
  };

  const existing = await prisma.profile.findFirst();
  if (existing) {
    await prisma.profile.update({ where: { id: existing.id }, data });
  } else {
    await prisma.profile.create({ data });
  }

  revalidatePath("/profile");
  revalidatePath("/");
}

export async function addExperience(formData: FormData) {
  const last = await prisma.experience.findFirst({ orderBy: { sortOrder: "desc" } });
  const row = await prisma.experience.create({
    data: {
      type: str(formData, "type", "科研"),
      title: str(formData, "title"),
      period: str(formData, "period"),
      description: str(formData, "description"),
      evidence: str(formData, "evidence"),
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
    select: { id: true },
  });
  revalidatePath("/experience");
  revalidatePath("/");
  return { id: row.id };
}

/** 行内自动保存可能晚于删除到达：记录不存在时静默返回，不当成错误 */
export async function updateExperience(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!id) return;
  await prisma.experience.updateMany({
    where: { id },
    data: {
      type: str(formData, "type", "科研"),
      title: str(formData, "title"),
      period: str(formData, "period"),
      description: str(formData, "description"),
      evidence: str(formData, "evidence"),
    },
  });
  revalidatePath("/experience");
  revalidatePath("/");
}

export async function deleteExperience(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!id) return;
  await prisma.experience.delete({ where: { id } });
  revalidatePath("/experience");
  revalidatePath("/");
}

/** 证据只允许来自这两个分类 */
const EVIDENCE_CATEGORIES = ["论文 · 专利 · 竞赛", "荣誉 · 社会实践"];

/** 校验证据引用指向材料库中的真实分组（格式：分类/组名，不带后缀） */
async function assertEvidenceRef(evidence: string) {
  const idx = evidence.indexOf("/");
  if (idx <= 0 || idx === evidence.length - 1) {
    throw new Error("证据格式应为 分类/组名");
  }
  const category = evidence.slice(0, idx);
  const group = evidence.slice(idx + 1);
  if (!EVIDENCE_CATEGORIES.includes(category)) {
    throw new Error("证据只能来自 论文·专利·竞赛 或 荣誉·社会实践");
  }
  const hit = await prisma.material.findFirst({
    where: { category, group },
    select: { id: true },
  });
  if (!hit) throw new Error(`材料库中不存在 ${evidence}`);
}

export async function addAward(formData: FormData) {
  // 「添加」创建空行，证据留待行内自动保存时填写
  const last = await prisma.award.findFirst({ orderBy: { sortOrder: "desc" } });
  const row = await prisma.award.create({
    data: {
      date: str(formData, "date"),
      org: str(formData, "org"),
      content: str(formData, "content"),
      level: str(formData, "level"),
      grade: str(formData, "grade"),
      evidence: str(formData, "evidence"),
      sortOrder: (last?.sortOrder ?? 0) + 1,
    },
    select: { id: true },
  });
  revalidatePath("/experience");
  revalidatePath("/awards");
  revalidatePath("/");
  return { id: row.id };
}

export async function updateAward(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!id) return;
  const evidence = str(formData, "evidence");
  if (!evidence) throw new Error("奖励必须填写证据");
  await assertEvidenceRef(evidence);
  // 记录可能已被删除（自动保存晚于删除），updateMany 在此时不会抛错
  await prisma.award.updateMany({
    where: { id },
    data: {
      date: str(formData, "date"),
      org: str(formData, "org"),
      content: str(formData, "content"),
      level: str(formData, "level"),
      grade: str(formData, "grade"),
      evidence,
    },
  });
  revalidatePath("/experience");
  revalidatePath("/awards");
  revalidatePath("/");
}

export async function deleteAward(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!id) return;
  await prisma.award.delete({ where: { id } });
  revalidatePath("/experience");
  revalidatePath("/awards");
  revalidatePath("/");
}

export async function updateTarget(formData: FormData) {
  const id = Number(formData.get("id"));
  if (!id) return;
  await prisma.target.update({
    where: { id },
    data: {
      college: str(formData, "college"),
      majorCode: str(formData, "majorCode"),
      majorName: str(formData, "majorName"),
      degreeType: str(formData, "degreeType", "待确认"),
      deadline: str(formData, "deadline"),
      status: str(formData, "status", "未开始"),
      note: str(formData, "note"),
    },
  });
  revalidatePath("/targets");
  revalidatePath("/");
}

/** 目标院校的局部更新：改校名/批次/链接/勾材料，只传要改的字段 */
export type TargetPatch = Partial<{
  school: string;
  college: string;
  majorCode: string;
  majorName: string;
  degreeType: string;
  channel: string;
  materials: string;
  link: string;
}>;

export async function patchTarget(id: number, patch: TargetPatch) {
  if (!id) return;
  await prisma.target.update({ where: { id }, data: patch });
  revalidatePath(`/targets/${id}`);
  revalidatePath("/targets");
}

/** 上传走 API route，无法自带 revalidate，上传完由前端调这个刷新详情页 */
export async function revalidateTarget(id: number) {
  if (!id) return;
  revalidatePath(`/targets/${id}`);
}

export async function addTarget(channel = "预推免") {
  const last = await prisma.target.findFirst({ orderBy: { sortOrder: "desc" } });
  const created = await prisma.target.create({
    data: { school: "", channel, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  revalidatePath("/targets");
  return created.id;
}

export async function deleteTarget(id: number) {
  if (!id) return;
  await prisma.target.delete({ where: { id } });
  revalidatePath("/targets");
}

/** 学校下的报考方向（学院+专业），阶段与关键日期都存在这一级 */
export type MajorPatch = Partial<{
  college: string;
  majorName: string;
  majorCode: string;
  degreeType: string;
  direction: string;
  noticeUrl: string;
  materials: string;
  status: string;
  applyAt: string;
  examAt: string;
  resultAt: string;
}>;

export async function addMajor(targetId: number) {
  if (!targetId) return;
  const [last, parent] = await Promise.all([
    prisma.targetMajor.findFirst({ where: { targetId }, orderBy: { sortOrder: "desc" } }),
    prisma.target.findUnique({ where: { id: targetId }, select: { status: true } }),
  ]);
  await prisma.targetMajor.create({
    data: {
      targetId,
      sortOrder: (last?.sortOrder ?? 0) + 1,
      status: parent?.status && parent.status !== "未开始" ? parent.status : "意向",
    },
  });
  revalidatePath(`/targets/${targetId}`);
  revalidatePath("/targets");
}

export async function patchMajor(id: number, targetId: number, patch: MajorPatch) {
  if (!id) return;
  await prisma.targetMajor.update({ where: { id }, data: patch });
  revalidatePath(`/targets/${targetId}`);
}

export async function deleteMajor(id: number, targetId: number) {
  if (!id) return;
  await prisma.targetMajor.delete({ where: { id } });
  revalidatePath(`/targets/${targetId}`);
}

export async function deleteTargetFile(id: number, targetId: number) {
  if (!id) return;
  const row = await prisma.targetFile.findUnique({ where: { id } });
  if (row?.storedPath) {
    const abs = resolveStored(row.storedPath);
    if (abs) await fs.rm(abs, { force: true }).catch(() => {});
  }
  await prisma.targetFile.delete({ where: { id } });
  revalidatePath(`/targets/${targetId}`);
}

/**
 * 重命名附件：只改展示名，磁盘上的文件名保持不变（下载时按 name 输出）。
 * 后缀强制跟随原文件，避免改出「.pdf 里装着 docx」这种打不开的东西。
 */
export async function renameTargetFile(id: number, targetId: number, name: string) {
  if (!id) return;
  const row = await prisma.targetFile.findUnique({ where: { id } });
  if (!row) return;
  const stem = name
    .trim()
    .replace(/\.[^.]*$/, "")
    .replace(/[\\/:*?"<>|]/g, "_")
    .slice(0, 80)
    .trim();
  if (!stem) return;
  const next = row.ext ? `${stem}.${row.ext}` : stem;
  if (next === row.name) return;
  await prisma.targetFile.update({ where: { id }, data: { name: next } });
  revalidatePath(`/targets/${targetId}`);
}

/* ------------------------------------------------------------ 套磁导师 */

/** 导师表单的字段；新建与编辑共用，编辑时传部分字段 */
export type AdvisorInput = Partial<{
  school: string;
  college: string;
  name: string;
  title: string;
  field: string;
  email: string;
  homepage: string;
  recruiting: string;
  stage: string;
  rating: number;
  firstAt: string;
  lastAt: string;
  note: string;
}>;

const ADVISOR_TEXT_KEYS = [
  "school",
  "college",
  "name",
  "title",
  "field",
  "email",
  "homepage",
  "recruiting",
  "stage",
  "firstAt",
  "lastAt",
  "note",
] as const;

/** 只放行白名单字段，评分钳到 0-5，避免把 undefined / 越界值写进库 */
function cleanAdvisor(input: AdvisorInput) {
  const data: Record<string, string | number> = {};
  for (const key of ADVISOR_TEXT_KEYS) {
    const v = input[key];
    if (typeof v === "string") data[key] = v.trim();
  }
  if (typeof input.rating === "number" && Number.isFinite(input.rating)) {
    data.rating = Math.max(0, Math.min(5, Math.round(input.rating)));
  }
  return data;
}

export async function addAdvisor(input: AdvisorInput) {
  const data = cleanAdvisor(input);
  const created = await prisma.advisor.create({
    data: { ...data, name: (data.name as string) || "未命名导师" },
  });
  revalidatePath("/advisors");
  return created.id;
}

export async function patchAdvisor(id: number, patch: AdvisorInput) {
  if (!id) return;
  await prisma.advisor.update({ where: { id }, data: cleanAdvisor(patch) });
  revalidatePath("/advisors");
}

export async function deleteAdvisor(id: number) {
  if (!id) return;
  await prisma.advisor.delete({ where: { id } });
  revalidatePath("/advisors");
}
