"use server";

import fs from "node:fs/promises";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { resolveStored } from "@/lib/files/stored-path";
import { FAMILY_FIELDS, STUDY_WORK_FIELDS, stringifyRows } from "@/lib/profile-rows";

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
    family: stringifyRows(str(formData, "family", "[]"), FAMILY_FIELDS),
    studyWork: stringifyRows(str(formData, "studyWork", "[]"), STUDY_WORK_FIELDS),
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

/* -------------------------------------------------- 经历库 / 奖励库 */

/** 行字段表：key → FormData 缺省值（str 的 fallback） */
const EXPERIENCE_FIELDS = { type: "科研", title: "", period: "", description: "", evidence: "" };
const AWARD_FIELDS = { date: "", org: "", content: "", level: "", grade: "", evidence: "" };

/** FormData → 行字段：按字段表提取并 trim */
function rowFields<F extends Record<string, string>>(fd: FormData, fields: F): { [K in keyof F]: string } {
  const out = {} as { [K in keyof F]: string };
  for (const key of Object.keys(fields) as (keyof F & string)[]) out[key] = str(fd, key, fields[key]);
  return out;
}

/** 新增骨架：sortOrder 追加到表尾，返回新行 id 并逐路径 revalidate */
async function addLibRow<F extends Record<string, string>>(
  fields: F,
  fd: FormData,
  paths: string[],
  table: {
    findLast: () => Promise<{ sortOrder: number } | null>;
    create: (data: { [K in keyof F]: string } & { sortOrder: number }) => Promise<{ id: number }>;
  },
): Promise<{ id: number }> {
  const last = await table.findLast();
  const row = await table.create({ ...rowFields(fd, fields), sortOrder: (last?.sortOrder ?? 0) + 1 });
  for (const p of paths) revalidatePath(p);
  return row;
}

/** 更新骨架：行内自动保存可能晚于删除到达，记录不存在时静默返回，不当成错误 */
async function updateLibRow<F extends Record<string, string>>(
  fields: F,
  fd: FormData,
  paths: string[],
  update: (id: number, data: { [K in keyof F]: string }) => Promise<unknown>,
  assert?: (fd: FormData) => Promise<void>,
): Promise<void> {
  const id = Number(fd.get("id"));
  if (!id) return;
  if (assert) await assert(fd);
  await update(id, rowFields(fd, fields));
  for (const p of paths) revalidatePath(p);
}

/** 删除骨架：按 id 删行后逐路径 revalidate */
async function deleteLibRow(
  fd: FormData,
  paths: string[],
  del: (id: number) => Promise<unknown>,
): Promise<void> {
  const id = Number(fd.get("id"));
  if (!id) return;
  await del(id);
  for (const p of paths) revalidatePath(p);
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

export async function addExperience(formData: FormData) {
  return addLibRow(EXPERIENCE_FIELDS, formData, ["/experience", "/"], {
    findLast: () => prisma.experience.findFirst({ orderBy: { sortOrder: "desc" } }),
    create: (data) => prisma.experience.create({ data, select: { id: true } }),
  });
}

export async function updateExperience(formData: FormData) {
  return updateLibRow(EXPERIENCE_FIELDS, formData, ["/experience", "/"], (id, data) =>
    prisma.experience.updateMany({ where: { id }, data }),
  );
}

export async function deleteExperience(formData: FormData) {
  return deleteLibRow(formData, ["/experience", "/"], (id) => prisma.experience.delete({ where: { id } }));
}

export async function addAward(formData: FormData) {
  // 「添加」创建空行，证据留待行内自动保存时填写
  return addLibRow(AWARD_FIELDS, formData, ["/experience", "/awards", "/"], {
    findLast: () => prisma.award.findFirst({ orderBy: { sortOrder: "desc" } }),
    create: (data) => prisma.award.create({ data, select: { id: true } }),
  });
}

export async function updateAward(formData: FormData) {
  return updateLibRow(
    AWARD_FIELDS,
    formData,
    ["/experience", "/awards", "/"],
    (id, data) => prisma.award.updateMany({ where: { id }, data }),
    async (fd) => {
      const evidence = str(fd, "evidence");
      if (!evidence) throw new Error("奖励必须填写证据");
      await assertEvidenceRef(evidence);
    },
  );
}

export async function deleteAward(formData: FormData) {
  return deleteLibRow(formData, ["/experience", "/awards", "/"], (id) => prisma.award.delete({ where: { id } }));
}

/** 目标院校的局部更新：改校名/批次/报名链接，只传要改的字段 */
export type TargetPatch = Partial<{
  school: string;
  channel: string;
  link: string;
}>;

export async function patchTarget(id: number, patch: TargetPatch) {
  await prisma.target.update({ where: { id }, data: patch });
  revalidatePath(`/targets/${id}`);
  revalidatePath("/targets");
}

/** 上传走 API route，无法自带 revalidate，上传完由前端调这个刷新详情页 */
export async function revalidateTarget(id: number) {
  revalidatePath(`/targets/${id}`);
}

export async function addTarget(channel: string) {
  const last = await prisma.target.findFirst({ orderBy: { sortOrder: "desc" } });
  const created = await prisma.target.create({
    data: { school: "", channel, sortOrder: (last?.sortOrder ?? 0) + 1 },
  });
  revalidatePath("/targets");
  return created.id;
}

export async function deleteTarget(id: number) {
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
  const last = await prisma.targetMajor.findFirst({ where: { targetId }, orderBy: { sortOrder: "desc" } });
  await prisma.targetMajor.create({
    data: {
      targetId,
      sortOrder: (last?.sortOrder ?? 0) + 1,
      status: "正在报名中",
    },
  });
  revalidatePath(`/targets/${targetId}`);
  revalidatePath("/targets");
}

export async function patchMajor(id: number, targetId: number, patch: MajorPatch) {
  await prisma.targetMajor.update({ where: { id }, data: patch });
  revalidatePath(`/targets/${targetId}`);
}

export async function deleteMajor(id: number, targetId: number) {
  await prisma.targetMajor.delete({ where: { id } });
  revalidatePath(`/targets/${targetId}`);
}

export async function deleteTargetFile(id: number, targetId: number) {
  const row = await prisma.targetFile.findUnique({ where: { id } });
  if (row?.storedPath) {
    const abs = resolveStored(row.storedPath);
    if (abs) await fs.rm(abs, { force: true });
  }
  await prisma.targetFile.delete({ where: { id } });
  revalidatePath(`/targets/${targetId}`);
}

/**
 * 重命名附件：只改展示名，磁盘上的文件名保持不变（下载时按 name 输出）。
 * 后缀强制跟随原文件，避免改出「.pdf 里装着 docx」这种打不开的东西。
 */
export async function renameTargetFile(id: number, targetId: number, name: string) {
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
  await prisma.advisor.update({ where: { id }, data: cleanAdvisor(patch) });
  revalidatePath("/advisors");
}

export async function deleteAdvisor(id: number) {
  await prisma.advisor.delete({ where: { id } });
  revalidatePath("/advisors");
}
