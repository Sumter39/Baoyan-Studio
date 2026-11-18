"use client";

import { useState } from "react";

export type PromptViewData = {
  id: string;
  group: string;
  short: string;
  full: string;
};

/** 正文按中文文书排版（系统字体），{变量} 高亮成轻 chip */
function Prose({ text }: { text: string }) {
  const parts = text.split(/(\{\w+\})/g);
  return (
    <div className="px-[18px] pb-16 pt-3.5 text-[13px] leading-[1.7] whitespace-pre-wrap text-neutral-700">
      {parts.map((part, i) =>
        /^\{\w+\}$/.test(part) ? (
          <span key={i} className="rounded bg-blue-50 px-1 py-0.5 text-[12px] text-blue-700">
            {part}
          </span>
        ) : (
          part
        ),
      )}
    </div>
  );
}

/** 主从布局：左侧按板块分组的索引（组头小灰字），右侧选中提示词全文 */
export function PromptsView({ prompts }: { prompts: PromptViewData[] }) {
  const [selId, setSelId] = useState(prompts[0]?.id ?? "");
  const cur = prompts.find((p) => p.id === selId) ?? prompts[0];

  // 按注册顺序分组（同组相邻铺平：桌面纵向叠、窄屏横向一行）
  const groups: { name: string; items: PromptViewData[] }[] = [];
  for (const p of prompts) {
    const g = groups[groups.length - 1];
    if (g && g.name === p.group) g.items.push(p);
    else groups.push({ name: p.group, items: [p] });
  }
  const nodes: React.ReactNode[] = [];
  for (const g of groups) {
    nodes.push(
      <div
        key={g.name}
        className="px-2 pt-3 pb-1.5 text-[12px] leading-none text-neutral-400 first:pt-1 max-lg:pt-1"
      >
        {g.name}
      </div>,
    );
    for (const p of g.items) {
      const sel = p.id === cur.id;
      nodes.push(
        <button
          key={p.id}
          type="button"
          onClick={() => setSelId(p.id)}
          className={`w-full shrink-0 rounded-lg px-2.5 py-[7px] text-left text-[13.5px] leading-tight font-medium transition-colors hover:bg-neutral-50 max-lg:w-auto ${
            sel ? "bg-neutral-100 font-semibold text-content-emphasis" : "text-neutral-700"
          }`}
        >
          {p.short}
        </button>,
      );
    }
  }

  return (
    <div className="flex flex-col overflow-hidden rounded-xl border border-border-subtle bg-white lg:flex-row">
      <aside className="flex w-[168px] flex-col shrink-0 border-r border-border-subtle p-2.5 max-lg:w-full max-lg:flex-row max-lg:items-center max-lg:overflow-x-auto max-lg:border-r-0 max-lg:border-b">
        {nodes}
      </aside>
      <main className="flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-border-subtle px-[18px] py-3">
          <span className="text-[16.5px] font-semibold text-content-emphasis">{cur.short}</span>
          <span className="rounded bg-neutral-100 px-2 py-1 font-mono text-[10.5px] leading-none text-neutral-500">
            {cur.id}
          </span>
        </div>
        <div className="relative min-w-0 flex-1">
          {/* key 换篇时重挂载，滚动复位到顶 */}
          <div key={cur.id} className="max-h-[560px] overflow-y-auto">
            <Prose text={cur.full} />
          </div>
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-white via-white/70 to-transparent" />
        </div>
      </main>
    </div>
  );
}
