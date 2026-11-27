import { connection } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import { WriterEditor } from "@/features/writer/editor";
import { sortByLibraryOrder } from "@/lib/materials";
import { PANE_LAYOUT_COOKIE_KEY, parsePaneLayoutCookie } from "@/lib/pane-layout-cookie";

// 页面读本地数据库并按当前时间计算，改为请求时渲染
export const instant = false;

export default async function WriterPage() {
  // 依赖当前时间与本地数据库：按请求渲染，避免构建期预渲染出快照
  await connection();
  // 布局 cookie 快照：SSR 首帧直出上次的三栏布局（无 cookie 用默认布局）
  const layout = parsePaneLayoutCookie((await cookies()).get(PANE_LAYOUT_COOKIE_KEY)?.value);
  const [experiences, awards, targets, targetMajors, advisors, mails, materials, profile] = await Promise.all([
    // 经历/奖项勾选清单顺序 = 档案页展示顺序（sortOrder 拖拽序，档案页同款 orderBy）
    prisma.experience.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.award.findMany({ orderBy: [{ sortOrder: "asc" }, { id: "asc" }] }),
    prisma.target.findMany({ orderBy: { id: "asc" } }),
    // 个人陈述的专业级联数据源：TargetMajor（学院/专业/学位/方向），学校经关联取
    prisma.targetMajor.findMany({
      orderBy: { id: "asc" },
      select: {
        id: true,
        targetId: true,
        college: true,
        majorName: true,
        majorCode: true,
        degreeType: true,
        direction: true,
        target: { select: { school: true } },
      },
    }),
    prisma.advisor.findMany({ orderBy: { id: "asc" }, select: { id: true, name: true, title: true, school: true, college: true, email: true } }),
    // 回复场景的往来邮件卡：渲染走 mail-body 的 Body 双管线（与导师界面同款），html 已消毒可直接用；
    // 正文传全文，截断交给 Body 的超长折叠（注入侧的 1200 截断在 threadBlock 内做）
    prisma.advisorMail.findMany({
      orderBy: { sentAt: "desc" },
      take: 500,
      select: { id: true, advisorId: true, direction: true, subject: true, body: true, html: true, sentAt: true },
    }),
    // 对话附件可选的材料库源文件（已落盘的源文件；派生转换件不出现在选择器），
    // 取回后按材料库展示顺序排（sortByLibraryOrder，见 lib/materials）
    prisma.material.findMany({
      where: { kind: "source", storedPath: { not: "" } },
      select: { id: true, name: true, category: true, ext: true, size: true, kind: true, group: true, sortOrder: true },
    }),
    prisma.profile.findFirst(),
  ]);

  const materialFiles = sortByLibraryOrder(materials);
  // 工作台占满内容区高度（布局已给 flex-1 min-h-0）；useSearchParams 已下沉到编辑器内的 SceneSync 叶子，编辑器主体不再被 Suspense 包裹
  return (
    <div className="h-full overflow-hidden">
      <WriterEditor
        layout={layout}
        experiences={experiences.map((e) => ({
          id: e.id,
          type: e.type,
          title: e.title,
          period: e.period,
          description: e.description,
          evidence: e.evidence,
        }))}
        awards={awards.map((a) => ({
          id: a.id,
          date: a.date,
          org: a.org,
          content: a.content,
          level: a.level,
          grade: a.grade,
        }))}
        targets={targets.map((t) => ({
          id: t.id,
          school: t.school,
        }))}
        targetMajors={targetMajors.map((m) => ({
          id: m.id,
          targetId: m.targetId,
          school: m.target.school,
          college: m.college,
          majorName: m.majorName,
          majorCode: m.majorCode,
          degreeType: m.degreeType,
          direction: m.direction,
        }))}
        advisors={advisors.map((a) => ({
          id: a.id,
          name: a.name,
          title: a.title,
          school: a.school,
          college: a.college,
          email: a.email,
        }))}
        mails={mails.map((m) => ({
          id: m.id,
          advisorId: m.advisorId,
          direction: m.direction,
          subject: m.subject,
          body: m.body,
          html: m.html ?? "",
          sentAt: m.sentAt.toISOString(),
        }))}
        materials={materialFiles}
        profile={{
          name: profile?.name ?? "",
          school: profile?.school ?? "",
          college: profile?.college ?? "",
          major: profile?.major ?? "",
          degree: profile?.degree ?? "",
          enrollYear: profile?.enrollYear ?? "",
          graduationYear: profile?.graduationYear ?? "",
          gender: profile?.gender ?? "",
          hometown: profile?.hometown ?? "",
          birthDate: profile?.birthDate ?? "",
          ethnicity: profile?.ethnicity ?? "",
          politicalStatus: profile?.politicalStatus ?? "",
          phone: profile?.phone ?? "",
          email: profile?.email ?? "",
          summary: profile?.summary ?? "",
          studyWork: profile?.studyWork ?? "[]",
          family: profile?.family ?? "[]",
          tags: profile?.tags ?? "[]",
          gpa: profile?.gpa ?? "",
          gpaScale: profile?.gpaScale ?? "",
          rank: profile?.rank ?? "",
          rankTotal: profile?.rankTotal ?? "",
          rankAll: profile?.rankAll ?? "",
          rankAllTotal: profile?.rankAllTotal ?? "",
          cet4: profile?.cet4 ?? "",
          cet6: profile?.cet6 ?? "",
          ielts: profile?.ielts ?? "",
          toefl: profile?.toefl ?? "",
          gre: profile?.gre ?? "",
        }}
      />
    </div>
  );
}
