import {
  Award,
  FileBadge,
  FileText,
  GraduationCap,
  IdCard,
  Image as ImageIcon,
  Languages,
  Mail,
  PenLine,
  Presentation,
  ScrollText,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export type FolderDef = {
  key: string;
  name: string;
  desc: string;
  required: boolean;
  legacy: string[];
};

export const FOLDERS: FolderDef[] = [
  {
    key: "resume",
    name: "个人简历",
    desc: "一到两页，PDF 优先",
    required: true,
    legacy: ["1-个人简历"],
  },
  {
    key: "transcript",
    name: "成绩单与排名",
    desc: "教务盖章版 + 排名证明",
    required: true,
    legacy: ["3-本科成绩单+专业排名"],
  },
  {
    key: "english",
    name: "英语能力证明",
    desc: "四六级成绩单或雅思托福",
    required: true,
    legacy: ["4-英语能力证明", "英语成绩"],
  },
  {
    key: "awards",
    name: "论文 · 专利 · 竞赛",
    desc: "录用通知、证书扫描件",
    required: true,
    legacy: ["5-论文+专利+软著+学科竞赛证书", "论文与获奖"],
  },
  {
    key: "honors",
    name: "荣誉 · 社会实践",
    desc: "奖学金、优秀学生证明",
    required: false,
    legacy: ["6-个人荣誉+社会实践证明", "荣誉证书"],
  },
  {
    key: "photo",
    name: "证件照",
    desc: "白底，一寸与两寸各一张",
    required: true,
    legacy: ["9-证件照"],
  },
  {
    key: "identity",
    name: "身份证 · 学籍信息",
    desc: "身份证正反面、学生证、学籍验证报告",
    required: true,
    legacy: ["10-身份证 学生证+学籍验证报告", "身份证件"],
  },
  {
    key: "recommendation",
    name: "电子签名",
    desc: "导师推荐信 + 电子签名图",
    required: true,
    legacy: ["11-导师推荐信+电子签名", "推荐信"],
  },
  {
    key: "interview",
    name: "面试 PPT",
    desc: "自我介绍与讲稿",
    required: false,
    legacy: ["8-面试PPT", "面试材料"],
  },
];

export const UPLOAD_FOLDER = "用户上传";

export function folderOf(category: string): FolderDef | null {
  if (!category) return null;
  const byName = FOLDERS.find((f) => f.name === category);
  if (byName) return byName;
  const byLegacy = FOLDERS.find((f) => f.legacy.includes(category));
  if (byLegacy) return byLegacy;
  const stripped = category.replace(/^\d+-/, "");
  return FOLDERS.find((f) => f.name === stripped || f.legacy.some((l) => l.replace(/^\d+-/, "") === stripped)) ?? null;
}

export function folderByKey(key: string): FolderDef | undefined {
  return FOLDERS.find((f) => f.key === key);
}

export function groupCounts(rows: Array<{ category: string }>): Record<string, number> {
  return rows.reduce<Record<string, number>>((acc, r) => {
    const folder = folderOf(r.category);
    const key = folder?.key ?? "other";
    acc[key] = (acc[key] ?? 0) + 1;
    return acc;
  }, {});
}

/** 每个文件夹里的文档组数（一组 = 用户上传的一个文件，含派生出的 PDF 与图片） */
export function folderGroupCounts(
  rows: Array<{ category: string; group: string }>,
): Record<string, number> {
  const seen = new Set<string>();
  const acc: Record<string, number> = {};
  for (const r of rows) {
    const key = folderOf(r.category)?.key;
    if (!key) continue;
    // 与 FolderView 的展示口径保持一致：没有 group 的行不构成一个可见的组，
    // 否则侧栏会显示「有 N 个」而正文里什么都看不到
    if (!r.group) continue;
    const id = `${key}\u0000${r.group}`;
    if (seen.has(id)) continue;
    seen.add(id);
    acc[key] = (acc[key] ?? 0) + 1;
  }
  return acc;
}

export const FOLDER_ICONS: Record<string, LucideIcon> = {
  resume: FileText,
  transcript: GraduationCap,
  english: Languages,
  awards: Award,
  honors: FileBadge,
  photo: ImageIcon,
  identity: IdCard,
  recommendation: Mail,
  interview: Presentation,
  application: ScrollText,
};
