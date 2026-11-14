"use client";

import { Fragment, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { GripVertical } from "lucide-react";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { useCardDrag } from "@/lib/use-card-drag";

type Kind = "experience" | "award";

/** 经历库 / 奖励库的行容器：把手悬停出现在行左缘，拖动排序后 POST /api/reorder 落库 */
export function DragRows({
  kind,
  items,
}: {
  kind: Kind;
  items: { id: number; node: ReactNode }[];
}) {
  const router = useRouter();
  const drag = useCardDrag({
    keys: items.map((it) => String(it.id)),
    onPersist: (ordered) => {
      fetch("/api/reorder", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, ids: ordered.map(Number) }),
      })
        .then((r) => r.json())
        .then((j) => {
          if (!j.ok) throw new Error(j.error ?? "保存失败");
          router.refresh();
        })
        .catch(() => toast.error("排序保存失败"));
    },
  });

  return (
    <div ref={drag.listRef}>
      {drag.ordered.map((key) => {
        const item = items.find((it) => String(it.id) === key);
        if (!item) return null;
        const active = drag.isActive(key);
        return (
          <Fragment key={key}>
            {/* 拖动时同一 DOM 节点原地转为 fixed 跟随指针（节点不能换位，否则 pointer capture 丢失）。
                position 用内联样式强制——基类 relative 会与 fixed 类冲突，relative+视口坐标偏移会让行飞出 */}
            <div
              ref={drag.setCardEl(key)}
              data-drag-card
              data-key={key}
              className={cn(
                "relative border-b border-border-subtle/40 pl-7 last:border-b-0",
                active && "z-50 cursor-grabbing rounded-xl bg-white shadow-xl ring-1 ring-black/10",
              )}
              style={
                active
                  ? { position: "fixed", width: drag.width, left: 0, top: 0, willChange: "transform" }
                  : undefined
              }
            >
              {item.node}
              <span
                onPointerDown={(e) => drag.onHandlePointerDown(e, key)}
                style={{ touchAction: "none" }}
                title="拖动排序"
                className="absolute inset-y-0 left-0 z-10 flex w-7 cursor-grab items-center justify-center text-neutral-300 transition-colors hover:text-neutral-600 active:cursor-grabbing"
              >
                <GripVertical size={13} />
              </span>
            </div>
            {active ? (
              <div
                aria-hidden
                data-drag-placeholder
                style={{ height: drag.height }}
                className="my-2 ml-7 mr-3 rounded-lg border-2 border-dashed border-border-subtle bg-neutral-50/60"
              />
            ) : null}
          </Fragment>
        );
      })}
    </div>
  );
}
