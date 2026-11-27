"use client";

import { Tip } from "@/components/ui/tooltip";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Stage } from "@/features/writer/stageshow-kit/stage";
import type { Act } from "@/features/writer/stageshow-kit/act";
import { Bar } from "@/features/writer/stageshow-kit/window";
import { States } from "@/features/writer/stageshow-kit/motion/States";
import { cn } from "@/lib/utils";

/** 对话门禁条目的定位目标（与参数卡上的 data-gate 锚点一一对应） */
export type GateItemId = "advisor" | "major" | "recommender" | "recommender-level";
export type WriterGateItem = { id: GateItemId; label: string };

/** 右侧演示动画的剧情：跟随缺失条目选最近的剧本 */
type GateVariant = "advisor" | "major" | "recommend";

type DemoState = { c: string[]; f: string[]; chat: boolean };

/** 演示剧本跟随缺失条目选最近的剧情：列名与填充值按场景给（推荐信额外带推荐人四框行） */
const DEMO: Record<
  GateVariant,
  { cols: string[]; vals: string[]; four: boolean; fourLabels: string[]; fourVals: string[] }
> = {
  advisor: {
    cols: ["学校", "学院", "导师"],
    vals: ["同济大学", "计算机学院", "李华 教授"],
    four: false,
    fourLabels: [],
    fourVals: [],
  },
  major: {
    cols: ["学校", "学院", "专业"],
    vals: ["同济大学", "计算机学院", "计算机科学与技术"],
    four: false,
    fourLabels: [],
    fourVals: [],
  },
  recommend: {
    cols: ["学校", "学院", "专业"],
    vals: ["同济大学", "计算机学院", "计算机科学与技术"],
    four: true,
    fourLabels: ["身份", "职称", "姓名", "层次"],
    fourVals: ["任课教师", "教授", "李华", "直博"],
  },
};

const DEMO_INITIAL: DemoState = { c: ["", "", ""], f: ["", "", "", ""], chat: false };

/** 剧情（整体偏快）：光标逐个点级联框填值（下级死框随上级变实框，同真实级联行为）→ 推荐信四框逐个填上文字值 →
 *  对话胶囊点亮收尾；收尾时所有框都已填，poster 即收尾帧（reduce-motion 下静帧可见） */
function demoScript(variant: GateVariant) {
  const conf = DEMO[variant];
  return async (a: Act<DemoState>) => {
    await a.wait(400);
    for (let i = 0; i < 3; i++) {
      await a.click(`col${i}`);
      a.put((s) => ({ c: s.c.map((x, j) => (j === i ? conf.vals[i] : x)) }));
      await a.wait(280);
    }
    if (conf.four) {
      for (let i = 0; i < conf.fourVals.length; i++) {
        a.put((s) => ({ f: s.f.map((x, j) => (j === i ? conf.fourVals[i] : x)) }));
        await a.wait(200);
      }
      await a.wait(250);
    }
    a.put({ chat: true });
    await a.move({ x: 284, y: 128 });
    await a.wait(1600);
  };
}

/** 演示动画：进场播一遍，悬停重播（重新挂载 Stage）；常驻界面不做无限循环。
 *  形态照抄右栏参数卡与输入框的真实布局（标签在框上方、级联三框、推荐信四小框、白色胶囊输入坞）。
 *  stageKey 变化 = 场景/会话/条目集换了，重挂 Stage 从头播 */
function GateDemo({ variant, stageKey }: { variant: GateVariant; stageKey: string }) {
  const [hoverRun, setHoverRun] = useState(0);
  const conf = DEMO[variant];
  const script = useMemo(() => demoScript(variant), [variant]);
  const poster = useMemo<DemoState>(() => ({ c: conf.vals, f: conf.fourVals, chat: true }), [conf]);
  return (
    <Tip label="配置完成后即可开始对话">
      <div onPointerEnter={() => setHoverRun((n) => n + 1)} className="w-full shrink-0 @min-[560px]:w-[300px]">
        <Stage
          key={`${stageKey}:h${hoverRun}`}
          width={300}
          height={140}
          initial={DEMO_INITIAL}
          poster={poster}
          script={script}
          play="once"
          speed={1.2}
          unframed
          cursor={{ at: { x: 284, y: 128 }, ripple: true }}
        >
          {(s) => (
            // h-full：设计稿 140 高含光标活动区，演示本体 120——居中后与左列（标题+条目）高度中心对齐
            <div className="flex h-full flex-col justify-center">
              <div className="rounded-xl border border-neutral-200/80 bg-white p-2 shadow-[0_1px_4px_rgba(0,0,0,0.05)]">
                <div className="grid grid-cols-3 gap-1.5">
                  {conf.cols.map((label, i) => (
                    <div key={label} data-target={`col${i}`} data-cursor="pointer">
                      <div className="mb-[3px] text-[8px] leading-none text-neutral-400">{label}</div>
                      <div
                        className={cn(
                          "flex h-[20px] items-center rounded-[5px] border px-1.5",
                          s.c[i] ? "border-neutral-300 bg-white" : "border-dashed border-neutral-300/70 bg-neutral-50",
                        )}
                      >
                        <States
                          value={s.c[i] ? "v" : "p"}
                          align="start"
                          states={{
                            p: <Bar w={38} h={4} tone={2} />,
                            v: <span className="truncate text-[8.5px] font-medium text-neutral-700">{s.c[i]}</span>,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                {conf.four ? (
                  <div className="mt-1.5 grid grid-cols-4 gap-1.5">
                    {conf.fourLabels.map((label, i) => (
                      <div key={label}>
                        <div className="mb-[3px] text-[8px] leading-none text-neutral-400">{label}</div>
                        <div
                          className={cn(
                            "flex h-[20px] items-center rounded-[5px] border px-1 transition-colors",
                            s.f[i]
                              ? "border-neutral-300 bg-white"
                              : "border-dashed border-neutral-300/70 bg-neutral-50",
                          )}
                        >
                          <States
                            value={s.f[i] ? "v" : "p"}
                            align="start"
                            states={{
                              p: <Bar w={24} h={4} tone={2} />,
                              v: <span className="truncate text-[8px] font-medium text-neutral-700">{s.f[i]}</span>,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
              <div
                className={cn(
                  "mt-2 flex h-[26px] items-center gap-1.5 rounded-full border px-2 transition-colors duration-300",
                  s.chat
                    ? "border-neutral-300 bg-white shadow-[0_1px_5px_rgba(0,0,0,0.07)]"
                    : "border-neutral-200/70 bg-neutral-100/60",
                )}
              >
                <span className="size-[11px] shrink-0 rounded-full border border-neutral-300" />
                <Bar w={64} h={4} tone={s.chat ? 3 : 2} shrink />
                <span
                  className={cn(
                    "ml-auto size-[14px] shrink-0 rounded-full transition-colors duration-300",
                    s.chat ? "bg-neutral-900" : "bg-neutral-300",
                  )}
                />
              </div>
            </div>
          )}
        </Stage>
      </div>
    </Tip>
  );
}

/** 对话门禁引导卡：占输入框槽位（挂起询问表单同位），列出右侧参数卡还缺的必填项；
 *  条目点击 → 编辑器把参数卡对应区块滚动到位并高亮脉冲。右侧 stageshow 迷你动画演示「配置齐 → 对话解锁」。
 *  gateKey（场景:会话）或缺失条目集变化 → Stage 重挂，动画跟随「用户看到这张卡的时刻」从头播，
 *  而不是在页面加载的瞬间播完停在终态。 */
export function GateCard({
  items,
  onItem,
  gateKey = "",
}: {
  items: WriterGateItem[];
  onItem: (id: GateItemId) => void;
  gateKey?: string;
}) {
  const variant: GateVariant = items.some((i) => i.id.startsWith("recommender"))
    ? "recommend"
    : items.some((i) => i.id === "advisor")
      ? "advisor"
      : "major";
  // 条目集变化（用户填掉一项等）也重播：演示剧本跟随还缺的内容
  const itemsKey = items.map((i) => i.id).join(",");
  const [epoch, setEpoch] = useState(0);
  const prevKey = useRef(itemsKey);
  useEffect(() => {
    if (prevKey.current !== itemsKey) {
      prevKey.current = itemsKey;
      setEpoch((e) => e + 1);
    }
  }, [itemsKey]);
  return (
    <div
      className="@container rounded-[24px] bg-white px-5 py-4 shadow-[0_0_0_1px_rgba(0,0,0,0.04),0_4px_16px_rgba(0,0,0,0.04)]"
      style={{ animation: "picker-in 160ms ease-out" }}
    >
      {/* 窄栏上下堆叠、宽栏左右并排（聊天栏宽随用户拖拽变化，动画始终可见） */}
      <div className="flex flex-col gap-4 @min-[560px]:flex-row @min-[560px]:items-center @min-[560px]:gap-6">
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-content-emphasis">开始对话前，先完成右侧配置</p>
          <div className="mt-2 flex flex-col gap-0.5">
            {items.map((it, i) => (
              <button
                key={it.id}
                type="button"
                onClick={() => onItem(it.id)}
                className="group -mx-1 flex cursor-pointer items-center gap-2 rounded-lg px-1 py-1.5 text-left transition-colors hover:bg-neutral-50"
              >
                <span className="flex size-[18px] shrink-0 items-center justify-center rounded-full bg-neutral-100 text-[10.5px] font-medium tabular-nums text-neutral-500">
                  {i + 1}
                </span>
                <span className="min-w-0 flex-1 text-[13px] text-neutral-700">{it.label}</span>
                <ArrowRight
                  size={13}
                  className="shrink-0 text-neutral-300 transition-[color,transform] group-hover:translate-x-0.5 group-hover:text-neutral-500"
                />
              </button>
            ))}
          </div>
        </div>
        <GateDemo variant={variant} stageKey={`${gateKey}:${epoch}`} />
      </div>
    </div>
  );
}
