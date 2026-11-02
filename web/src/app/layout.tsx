import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";
import { AppSidebar } from "@/components/app-sidebar";
import { MailSyncHeartbeat } from "@/components/mail-sync-heartbeat";
import { SiteHeader } from "@/components/site-header";
import { ContentShell } from "@/components/content-shell";
import { Toaster } from "@/components/ui/sonner";
import { DevRouteWarmer } from "@/components/dev-route-warmer";
import { prisma } from "@/lib/prisma";
import { folderGroupCounts } from "@/lib/folders";
import { schoolRank } from "@/lib/advisors";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "保研 Studio",
  description: "把保研材料沉淀成一份事实库，按院校自动产出文书",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const [profile, materials, experienceCount, awardCount, targets, advisors, aiUnanalyzed, aiDrafts] = await Promise.all([
    prisma.profile.findFirst().catch(() => null),
    prisma.material
      .findMany({ select: { category: true, group: true } })
      .catch(() => [] as Array<{ category: string; group: string }>),
    prisma.experience.count().catch(() => 0),
    prisma.award.count().catch(() => 0),
    prisma.target.findMany({ select: { channel: true } }).catch(() => [] as Array<{ channel: string }>),
    // 与 /advisors 页同源：下面按 schoolRank 重排后再插入 counts，保证抽屉「按学校」与主界面顺序一致
    prisma.advisor
      .findMany({
        select: { school: true },
        orderBy: [{ updatedAt: "desc" }, { id: "desc" }],
      })
      .catch(() => [] as Array<{ school: string }>),
    // 导师抽屉 AI 助手的两个统计：未分析来信 / 待确认草稿
    prisma.advisorMail
      .count({ where: { direction: "in", aiAnalyzedAt: null } })
      .catch(() => 0),
    prisma.advisorAiDraft.count({ where: { status: "pending" } }).catch(() => 0),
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

  return (
    <html lang="zh-CN" className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
      <body className="min-h-screen">
        <div className="min-h-screen lg:grid lg:grid-cols-[min-content_minmax(0,1fr)]">
          {/* 侧栏：fixed 抽层，lg 起常驻 sticky；面板按分区弹出/收起 */}
          <AppSidebar name={profile?.name ?? "用户"} counts={counts} />
          <MailSyncHeartbeat />

          {/* 主区：neutral-200 底 + 白色圆角内容层 */}
          <div className="h-screen bg-neutral-200 lg:pb-2 lg:pr-2 lg:pt-2">
            {/* scrollbar-gutter 常驻：筛选/展开导致内容高度变化时滚动条出现消失不再推动整行内容 */}
            <div className="relative h-full overflow-y-auto bg-neutral-100 pt-px [scrollbar-gutter:stable] lg:rounded-xl lg:bg-white">
              <div className="flex min-h-full flex-col rounded-t-[inherit] bg-neutral-100 lg:bg-white">
                <SiteHeader />
                <div className="flex-1 rounded-t-[inherit] bg-white pt-3 lg:pt-5">
                  <ContentShell>{children}</ContentShell>
                </div>
              </div>
            </div>
          </div>
        </div>
        {/* 全局 toast 出口（sonner）：同步/删除/复制提示都走这里 */}
        <Toaster position="top-center" richColors />
        {/* dev 路由预热：首次启动后空闲时预编译全部页面，消除首次点击的编译延迟（仅 dev 生效） */}
        <DevRouteWarmer />
      </body>
    </html>
  );
}
