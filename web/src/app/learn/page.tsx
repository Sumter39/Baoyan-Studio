import { BookOpen } from "lucide-react";
import { PageHeader, Panel } from "@/components/kit";

// 页面读本地数据库并按当前时间计算，改为请求时渲染
export const instant = false;

export const metadata = { title: "课程学习 · 保研 Studio" };

export default function LearnPage() {
  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title="课程学习"
        desc="上传目标院校面试涉及的课件，生成考点速记与追问清单（规划中）"
      />

      <Panel title="该模块为占位页">
        <div className="flex items-start gap-3 px-5 py-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-neutral-200 text-neutral-700">
            <BookOpen size={18} strokeWidth={1.7} />
          </div>
          <div className="flex flex-col gap-1.5">
            <p className="text-sm font-semibold text-[#171717]">
              课程学习（Beta）尚未开放
            </p>
            <p className="max-w-xl text-[13px] leading-5 text-neutral-500">
              规划能力：上传课件 PDF / PPT，按章节生成「可能被追问的知识点 +
              一句话答案」，并标注出处页码。上线后会从材料库取文件，无需重复上传。
            </p>
          </div>
        </div>
      </Panel>
    </div>
  );
}
