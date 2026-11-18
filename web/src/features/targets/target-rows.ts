import { prisma } from "@/lib/prisma";
import { schoolStatusOf, type Channel } from "@/lib/targets";

/** 一个报考专业：学校下可以挂多个，附件分开挂 */
export type MajorRow = {
  id: number;
  college: string;
  majorName: string;
  majorCode: string;
  degreeType: string;
  direction: string;
  noticeUrl: string;
  status: string;
  applyAt: string;
};

/** 一所学校：壳（校名 + 批次），状态由专业进度聚合 */
export type TargetRow = {
  id: number;
  school: string;
  channel: string;
  status: string;
  link: string;
  majors: MajorRow[];
};

/** 库行 → 展示行；三个 || 默认值是展示层收口（写入方保证非空，这里仍兜底） */
export function toMajorRow(m: {
  id: number;
  college: string;
  majorName: string;
  majorCode: string;
  degreeType: string;
  direction: string;
  noticeUrl: string;
  status: string;
  applyAt: string;
}): MajorRow {
  return {
    id: m.id,
    college: m.college,
    majorName: m.majorName,
    majorCode: m.majorCode,
    degreeType: m.degreeType || "待确认",
    direction: m.direction,
    noticeUrl: m.noticeUrl,
    status: m.status || "正在报名中",
    applyAt: m.applyAt,
  };
}

/** 读全量院校（按手动排序），视图自己再筛 */
export async function loadTargets(): Promise<TargetRow[]> {
  const rows = await prisma.target.findMany({
    orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
    include: { majors: { orderBy: [{ sortOrder: "asc" }, { id: "asc" }] } },
  });
  return rows.map((t) => {
    const majors = t.majors.map(toMajorRow);
    return {
      id: t.id,
      school: t.school,
      channel: t.channel || "预推免",
      status: schoolStatusOf(majors),
      link: t.link,
      majors,
    };
  });
}

export const byChannel = (rows: TargetRow[], channel: Channel) => rows.filter((t) => t.channel === channel);
