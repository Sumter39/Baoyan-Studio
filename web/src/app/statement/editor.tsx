"use client";

import { useMemo, useState } from "react";
import { Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { cn } from "@/lib/utils";

type Exp = {
  id: number;
  type: string;
  title: string;
  period: string;
  description: string;
};

type Target = { id: number; school: string; majorName: string; majorCode: string };

export function StatementEditor({
  experiences,
  targets,
  profile,
}: {
  experiences: Exp[];
  targets: Target[];
  profile: { name: string; school: string; major: string; gpa: string; rank: string; rankTotal: string; cet6: string };
}) {
  const [targetId, setTargetId] = useState<number | null>(targets[0]?.id ?? null);
  const [picked, setPicked] = useState<number[]>(experiences.slice(0, 3).map((e) => e.id));
  const [draft, setDraft] = useState("");
  const [words, setWords] = useState(1000);

  const target = useMemo(() => targets.find((t) => t.id === targetId), [targetId, targets]);

  function build() {
    const chosen = experiences.filter((e) => picked.includes(e.id));
    const lines: string[] = [];
    lines.push(`尊敬的${target?.school ?? "贵校"}评审老师：`);
    lines.push("");
    lines.push(
      `您好！我是${profile.school}${profile.major}专业本科生${profile.name}，前六学期平均学分绩点 ${profile.gpa}，专业排名 ${profile.rank}/${profile.rankTotal}，六级 ${profile.cet6} 分。希望申请${target?.majorName || target?.majorCode ? `${target.majorName || ""}${target.majorCode ? `（${target.majorCode}）` : ""}` : "贵院相关专业"}。`
    );
    lines.push("");
    lines.push("一、学业基础");
    lines.push(
      `本科阶段我系统学习了数学、算法、机器学习与计算机系统等课程，成绩稳定在专业前列，具备阅读英文文献与独立完成课程项目的能力。`
    );
    lines.push("");
    lines.push("二、科研与项目经历");
    chosen.forEach((e) => {
      lines.push(
        `${e.period}，我参与《${e.title}》。${e.description || ""}`
      );
    });
    lines.push("");
    lines.push("三、研究兴趣与规划");
    lines.push(
      `我希望在研究生阶段围绕智能软件系统与数据驱动方法继续深入，第一年夯实理论与工程基础，随后在导师指导下从真实问题出发完成从文献调研到实验验证的完整训练。（当前 ${Math.round(words)} 字上限）`
    );
    lines.push("");
    lines.push("感谢老师在百忙之中审阅我的材料，恳请考虑我的申请！");

    let text = lines.join("\n");
    if (words < text.length) text = text.slice(0, words);
    setDraft(text);
  }

  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="space-y-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-[14px]">选择目标院系</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 pt-0">
            <div className="max-h-[220px] space-y-1 overflow-y-auto pr-1">
              {targets.map((t) => (
                <button
                  key={t.id}
                  onClick={() => setTargetId(t.id)}
                  className={cn(
                    "w-full rounded-lg border px-2.5 py-1.5 text-left text-[12.5px] transition-colors",
                    targetId === t.id
                      ? "border-primary/40 bg-primary/10 text-foreground"
                      : "border-border/60 text-muted-foreground hover:bg-muted/40"
                  )}
                >
                  {t.school}
                  <span className="ml-1.5 text-[10.5px] opacity-70">
                    {t.majorName || t.majorCode || "待补专业"}
                  </span>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-[14px]">勾选经历</CardTitle>
            <CardDescription className="text-[11.5px]">
              只引用已勾选的经历，数字原样带入
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1 pt-0">
            {experiences.map((e) => {
              const on = picked.includes(e.id);
              return (
                <label
                  key={e.id}
                  className="flex cursor-pointer items-start gap-2 rounded-lg px-1.5 py-1.5 text-[12px] hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setPicked((p) => (on ? p.filter((x) => x !== e.id) : [...p, e.id]))
                    }
                    className="mt-0.5 size-3.5 accent-[var(--primary)]"
                  />
                  <span className="min-w-0 flex-1 leading-snug">{e.title}</span>
                </label>
              );
            })}
          </CardContent>
        </Card>

        <div className="space-y-1.5">
          <Label className="text-[11.5px] text-muted-foreground">字数上限</Label>
          <select
            value={words}
            onChange={(e) => setWords(Number(e.target.value))}
            className="h-9 w-full rounded-lg border border-input bg-transparent px-2.5 text-[13px] outline-none focus-visible:border-ring"
          >
            {[600, 800, 1000, 1200].map((n) => (
              <option key={n} value={n} className="bg-background">
                {n} 字
              </option>
            ))}
          </select>
        </div>

        <Button onClick={build} className="w-full" size="sm">
          <Wand2 size={13} /> 生成本地草稿
        </Button>
      </div>

      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-[14px]">草稿</CardTitle>
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {draft.length} 字
            </span>
          </div>
          <CardDescription className="text-[11.5px]">
            当前为本地模板拼装，未调用大模型；接入模型后会按院系侧重点重写
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            placeholder="点左侧「生成本地草稿」，这里会出现可编辑的正文"
            className="min-h-[520px] text-[13px] leading-7"
          />
          <p className="mt-2 flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Sparkles size={11} /> 可直接编辑，后续会接入事实校验：出现档案里没有的数字会标红
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
