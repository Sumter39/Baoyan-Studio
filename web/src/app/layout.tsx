import type { Metadata, Viewport } from "next";
import { connection } from "next/server";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppSidebar } from "@/features/shell/nav/sidebar";
import { MailSyncHeartbeat } from "@/features/shell/mail-sync-heartbeat";
import { SettingsSync } from "@/features/shell/settings-sync";
import { SiteHeader } from "@/features/shell/header/site-header";
import { ContentShell } from "@/features/shell/content-shell";
import { Toaster } from "@/components/ui/sonner";
import { DevRouteWarmer } from "@/features/shell/dev-route-warmer";
import { prisma } from "@/lib/prisma";
import { CourseHomeProvider } from "@/features/courses/home/course-home-provider";
import { COURSE_HOME_PREFS_KEY, parseCourseHomePrefs } from "@/features/courses/home/prefs";
import { folderGroupCounts } from "@/lib/files/folders";
import { schoolRank } from "@/lib/advisors";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "保研 Studio",
  description: "把保研材料沉淀成一份事实库，按院校自动产出文书",
};

// 手机上按桌面宽度排版：视口定成 1024 CSS px（Tailwind lg 断点），
// 横屏约缩放 0.85 呈电脑版布局；数字越大字越小
export const viewport: Viewport = {
  width: 1024,
};

// 侧栏计数来自本地数据库、且按当前时间算「最近到点」，整棵树按请求渲染
export const instant = false;

export default async function RootLayout({ children }: LayoutProps<"/">) {
  // 侧栏计数与「最近到点」都依赖当前时间与本地数据库，静态预渲染会写出过期快照，
  // 且在预渲染期访问当前时间会直接报 blocking-prerender-current-time，故改为请求时渲染
  await connection();

  const [profile, materials, experienceCount, awardCount, targets, advisors, aiUnanalyzed, aiDrafts, learnCourses, courseHomeSetting] =
    await Promise.all([
      prisma.profile.findFirst(),
      prisma.material.findMany({ select: { category: true, group: true } }),
      prisma.experience.count(),
      prisma.award.count(),
      prisma.target.findMany({ select: { channel: true } }),
      // 与 /advisors 页同源：下面按 schoolRank 重排后再插入 counts，保证抽屉「按学校」与主界面顺序一致
      prisma.advisor.findMany({
        select: { school: true },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      }),
      // 导师抽屉 AI 助手的两个统计：未分析来信 / 待确认草稿
      prisma.advisorMail.count({ where: { direction: "in", aiAnalyzedAt: null } }),
      prisma.advisorAiDraft.count({ where: { status: "pending" } }),
      prisma.learnCourse.findMany({ select: { id: true, name: true, updatedAt: true, pinned: true, archivedAt: true }, orderBy: { updatedAt: "desc" } }),
      // 课程主页界面偏好：SSR 读初值，客户端 provider 接管后写回同键
      prisma.appSetting.findUnique({ where: { key: COURSE_HOME_PREFS_KEY } }),
    ]);

  // experience / award 用独立 key，避免与文件夹 key（awards 已被「论文 · 专利 · 竞赛」占用）冲突
  const counts: Record<string, number> = {
    ...folderGroupCounts(materials),
    experience: experienceCount,
    award: awardCount,
    targets: targets.length,
    camp: targets.filter((t) => t.channel === "夏令营").length,
    pre: targets.filter((t) => t.channel === "预推免").length,
    jiu: targets.filter((t) => t.channel === "九推").length,
    other: targets.filter((t) => t.channel === "其它").length,
    advisors: advisors.length,
    aiUnanalyzed,
    aiDrafts,
  };

  // 导师按学校分组计数，抽屉里每个学校一条入口；学校先按固定顺序重排（清华 → 浙大 → 复旦 在前）
  const advisorSchools = [...new Set(advisors.map((a) => a.school || "未填学校"))].sort(
    (a, b) => schoolRank(a) - schoolRank(b),
  );
  for (const school of advisorSchools) {
    counts[`advisor:${school}`] = advisors.filter((a) => (a.school || "未填学校") === school).length;
  }

  // 侧栏/主页共用的课程投影与界面偏好（重命名、置顶、存档的乐观覆盖层在 provider 内）
  const courseHomePrefs = parseCourseHomePrefs(courseHomeSetting?.value ?? null);
  const learnCourseNav = learnCourses.map((c) => ({ id: c.id, name: c.name, updatedAt: c.updatedAt.toISOString(), pinned: c.pinned, archived: c.archivedAt != null }));

  return (
    <html lang="zh-CN" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-dvh">
        {/* dvh 而非 vh：手机浏览器地址栏收起后的 100vh 比可见区高，页面会多出一段可滚空白 */}
        <CourseHomeProvider initialPrefs={courseHomePrefs} courses={learnCourseNav}>
        <div className="min-h-dvh lg:grid lg:grid-cols-[min-content_minmax(0,1fr)]">
          {/* 侧栏：fixed 抽层，lg 起常驻 sticky；面板按分区弹出/收起 */}
          <AppSidebar name={profile?.name ?? "用户"} counts={counts} />
          <MailSyncHeartbeat />
          <SettingsSync />

          {/* 主区：neutral-200 底 + 白色圆角内容层；固定第 2 列，演示页隐藏侧栏时也不会被 min-content 挤成窄条。 */}
          <div className="flex h-dvh flex-col bg-neutral-200 lg:col-start-2 lg:pb-2 lg:pl-0 lg:pr-2 lg:pt-2">
            <div className="shrink-0 lg:pl-0">
              <SiteHeader />
            </div>
            {/* scrollbar-gutter 常驻：筛选/展开导致内容高度变化时滚动条出现消失不再推动整行内容 */}
            <div
              data-scroll-root
              className="relative min-h-0 flex-1 overflow-y-auto scroll-inset-y rounded-xl bg-neutral-100 [scrollbar-gutter:stable] lg:bg-white"
            >
              {/* h-full 给后代一个确定高度的链（ContentShell 靠它撑满/居中）；min-h-0 保证工作台这类整屏应用不被内容撑破，滚动收进各栏内部 */}
              <div className="flex h-full flex-col bg-white">
                <div className="min-h-0 flex flex-1 flex-col bg-white">
                  <ContentShell>{children}</ContentShell>
                </div>
              </div>
            </div>
          </div>
        </div>
        </CourseHomeProvider>
        {/* 全局 toast 出口（sonner）：同步/删除/复制提示都走这里 */}
        <Toaster position="top-center" richColors />
        {/* dev 路由预热：首次启动后空闲时预编译全部页面，消除首次点击的编译延迟（仅 dev 生效） */}
        <DevRouteWarmer />
      </body>
    </html>
  );
}
