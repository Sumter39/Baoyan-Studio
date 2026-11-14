"use client";

import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { toast } from "@/lib/toast";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { FolderPreview, fileUrl, type Preview } from "@/components/folder-preview";
import { FolderFileGroup, type FileRow } from "@/components/folder-file-group";
import { cn } from "@/lib/utils";
import { useCardDrag } from "@/lib/use-card-drag";
import { FOLDERS, type FolderDef } from "@/lib/folders";

/** 后端生成任务表的一条记录（/api/files/derive 的 GET 返回） */
type JobSnapshot = {
  sourceId: number;
  state: "queued" | "running" | "done" | "error";
  pct: number;
  cap: number;
  label: string;
  pdf?: boolean;
  images?: number;
  error?: string;
  phase?: "convert" | "images";
  pageDone?: number;
  pageTotal?: number;
  imageBase?: number;
};

/** 位置记忆：进入材料库且 URL 未指定文件夹时，恢复上次所在文件夹（没来过则到第一个） */
export function FolderMemory() {
  const router = useRouter();
  useEffect(() => {
    const last = localStorage.getItem("materials-folder");
    const hit = FOLDERS.find((f) => f.key === last);
    router.replace(`/materials?open=${hit ? hit.key : FOLDERS[0].key}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}

export function FolderView({
  folder,
  files,
}: {
  folder: FolderDef;
  files: FileRow[];
}) {
  const router = useRouter();

  // 位置记忆：所在文件夹落盘，供下次进入恢复
  useEffect(() => {
    localStorage.setItem("materials-folder", folder.key);
  }, [folder.key]);

  const grouped = files.filter((f) => f.group);

  const groups = new Map<string, FileRow[]>();
  for (const f of grouped) {
    const list = groups.get(f.group) ?? [];
    list.push(f);
    groups.set(f.group, list);
  }
  // 排序：只看**源文件行**的 sortOrder（派生行重建时如果漏带排序值，
  // 用 min 会让整组瞬移到最前，所以这里不把 pdf/image 行算进来）。
  // 同值（未排序）时按源行 id，源行 id 稳定，派生重建不会改变位置。
  const srcOrder = (rows: FileRow[]) => {
    const src = rows.find((r) => r.kind === "source");
    return src ? src.sortOrder : Math.min(...rows.map((r) => r.sortOrder));
  };
  const srcId = (rows: FileRow[]) => {
    const src = rows.find((r) => r.kind === "source");
    return src ? src.id : Math.min(...rows.map((r) => r.id));
  };
  const cards = [...groups.entries()].sort((a, b) => {
    const sa = srcOrder(a[1]);
    const sb = srcOrder(b[1]);
    if (sa !== sb) return sa - sb;
    return srcId(a[1]) - srcId(b[1]);
  });
  const names = cards.map(([g]) => g);
  const sourceIdOf = (g: string) =>
    groups.get(g)?.find((r) => r.kind === "source")?.id ?? 0;

  /* —— 拖拽：与经历库/奖励库同一份 use-card-drag 逻辑（占比换位 + 冷却防震荡）—— */
  function persistOrder(list: string[]) {
    if (list.join("\n") === names.join("\n")) return;
    const ids = list.map(sourceIdOf).filter(Boolean);
    fetch("/api/files/reorder", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ category: folder.name, ids }),
    })
      .then((r) => r.json())
      .then((j) => {
        if (!j.ok) throw new Error(j.error ?? "保存失败");
        router.refresh();
      })
      .catch(() => toast.error("排序保存失败"));
  }
  const drag = useCardDrag({ keys: names, onPersist: persistOrder });

  const [busy, setBusy] = useState(false);
  const [busyIds, setBusyIds] = useState<Set<number>>(new Set());
  const addBusy = (id: number) => setBusyIds((s) => new Set(s).add(id));
  const removeBusy = (id: number) =>
    setBusyIds((s) => {
      const n = new Set(s);
      n.delete(id);
      return n;
    });
  // 进度表用字符串键：JS 对象的键天生是字符串，用数字索引再 Number() 还原容易取空
  const [progs, setProgs] = useState<Record<string, { pct: number; cap: number; label: string }>>({});
  const [doneIds, setDoneIds] = useState<Record<number, true>>({});
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<{ id: number; group: string } | null>(null);
  const createRef = useRef<HTMLInputElement>(null);

  // Esc 关闭预览 / 取消删除确认
  useEffect(() => {
    if (!preview && !confirmDelete) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setPreview(null);
      setConfirmDelete(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [preview, confirmDelete]);

  // 进度补间：两次轮询（700ms）之间让进度条轻微前移，避免台阶感。
  // 步长刻意压小 —— 真实值以轮询结果为准，这里只是视觉填充
  const progCount = Object.keys(progs).length;
  useEffect(() => {
    if (progCount === 0) return;
    const t = setInterval(() => {
      setProgs((prev) => {
        const next: typeof prev = {};
        for (const [key, p] of Object.entries(prev)) {
          if (!p) continue;
          next[key] =
            p.pct < p.cap
              ? { ...p, pct: Math.min(p.cap, p.pct + Math.max(0.3, (p.cap - p.pct) * 0.02)) }
              : p;
        }
        return next;
      });
    }, 300);
    return () => clearInterval(t);
  }, [progCount]);

  // 轮询后台任务表：进度存在服务端，刷新页面/关掉标签再回来都能接上进行中的生成
  useEffect(() => {
    let alive = true;
    // 首次同步只记录已有状态，避免把之前的完成记录当成本次结果再弹一次提示
    const seen = new Map<number, string>();
    let inited = false;

    const tick = async () => {
      let data: { ok: boolean; jobs: JobSnapshot[] } | null = null;
      try {
        data = await fetch("/api/files/derive", { cache: "no-store" }).then((r) => r.json());
      } catch {
        return;
      }
      if (!alive || !data?.ok) return;

      const live: Record<string, { pct: number; cap: number; label: string }> = {};
      for (const j of data.jobs) {
        if (j.state === "queued") {
          live[String(j.sourceId)] = { pct: 3, cap: 60, label: "排队中…" };
          continue;
        }
        if (j.state !== "running") continue;

        if (j.phase === "convert") {
          // Word 转换阶段拿不到任何真实进度，只报阶段；进度条由本地补间缓慢前移给点动感
          live[String(j.sourceId)] = { pct: 8, cap: 40, label: "正在转换 PDF…" };
        } else if (j.phase === "images") {
          // 出图是真实的逐页推进，直接报「第几页 / 共几页」
          const base = j.imageBase ?? 58;
          const done = j.pageDone ?? 0;
          const total = j.pageTotal ?? 0;
          live[String(j.sourceId)] = {
            pct: total > 0 ? base + ((94 - base) * done) / total : base,
            cap: 94,
            label: total > 0 ? `正在生成逐页图片… ${done} / ${total}` : "正在生成逐页图片…",
          };
        } else {
          live[String(j.sourceId)] = { pct: j.pct, cap: j.cap, label: j.label };
        }
      }

      if (!inited) {
        for (const j of data.jobs) seen.set(j.sourceId, j.state);
        inited = true;
      } else {
        for (const j of data.jobs) {
          if (seen.get(j.sourceId) === j.state) continue;
          seen.set(j.sourceId, j.state);
          if (j.state === "done") {
            const id = j.sourceId;
            setDoneIds((s) => ({ ...s, [id]: true }));
            setTimeout(
              () =>
                setDoneIds((s) => {
                  const { [id]: _, ...rest } = s;
                  return rest;
                }),
              3500,
            );
            if (!j.pdf && !j.images) toast.info("没有需要生成的内容");
            else
              toast.success(
                `已生成${j.pdf ? " PDF" : ""}${j.pdf && j.images ? "与" : ""}${j.images ? ` ${j.images} 页图片` : ""}`,
              );
            router.refresh();
          } else if (j.state === "error") {
            toast.error(j.error ?? "生成失败");
            router.refresh();
          }
        }
      }

      setProgs((prev) => {
        const sameSize = Object.keys(prev).length === Object.keys(live).length;
        const next: typeof prev = {};
        let changed = !sameSize;
        for (const [k, v] of Object.entries(live)) {
          // 直接采用服务端算出的值：转换阶段是时间估算、出图阶段是页数，
          // 都比本地爬升值可信；两次轮询之间由 300ms 的爬升做补间
          next[k] = v;
          const local = prev[k];
          if (!local || local.pct !== v.pct || local.label !== v.label) changed = true;
        }
        return changed ? next : prev;
      });
    };

    void tick();
    const t = setInterval(tick, 400);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [router]);

  async function call(url: string, body: object) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json();
    if (!res.ok || !json.ok) throw new Error(json.error ?? "操作失败");
    router.refresh();
  }

  async function create(fileList: FileList) {
    setBusy(true);
    try {
      const body = new FormData();
      for (const f of Array.from(fileList)) body.append("files", f);
      body.append("folder", folder.name);
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "上传失败");
      toast.success(`已上传 ${json.count} 个文件`);
      if (json.failed?.length) {
        toast.error(
          `${json.failed.length} 个文件上传失败：${json.failed.map((f: { name: string }) => f.name).join("、")}`,
        );
      }
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "上传失败");
    } finally {
      setBusy(false);
    }
  }

  async function rename(sourceId: number, name: string) {
    addBusy(sourceId);
    try {
      await call("/api/files/rename", { sourceId, name });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "重命名失败");
    } finally {
      removeBusy(sourceId);
      setEditing(null);
    }
  }

  /** 生成：只负责把任务交进后台队列。进度由下面的轮询同步，刷新页面也能接上 */
  async function derive(sourceId: number) {
    if (progs[String(sourceId)] || busyIds.has(sourceId)) return;
    const key = String(sourceId);
    addBusy(sourceId);
    try {
      const res = await fetch("/api/files/derive", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sourceId }),
      });
      const j = await res.json().catch(() => null);
      if (!res.ok || !j?.ok) throw new Error(j?.error ?? "生成失败");
      setProgs((p) => ({
        ...p,
        [key]: { pct: j.job.pct, cap: j.job.cap, label: j.job.label },
      }));
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "生成失败");
    } finally {
      removeBusy(sourceId);
    }
  }

  async function replace(sourceId: number, file: File) {
    addBusy(sourceId);
    try {
      const body = new FormData();
      body.append("files", file);
      body.append("folder", folder.name);
      body.append("replaceSourceId", String(sourceId));
      const res = await fetch("/api/upload", { method: "POST", body });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json.error ?? "替换失败");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "替换失败");
    } finally {
      removeBusy(sourceId);
    }
  }

  /** 删除整个文件组：源文件、PDF 版、逐页图片由后端一并清掉 */
  async function confirmRemove() {
    if (!confirmDelete) return;
    const { id } = confirmDelete;
    addBusy(id);
    try {
      await call("/api/files/delete", { sourceId: id });
      setConfirmDelete(null);
      toast.success("已删除文件组");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "删除失败");
    } finally {
      removeBusy(id);
    }
  }

  /** 打开预览前先确认文件在盘上，丢失则提示而不是白屏 */
  async function openPreview(p: Preview) {
    const id =
      p.kind === "pdf"
        ? p.id
        : p.kind === "gallery"
          ? p.images[0]?.id
          : p.id;
    if (!id) return;
    try {
      const res = await fetch(fileUrl(id), { method: "HEAD" });
      if (!res.ok) {
        toast.error("文件已丢失，请点「生成」重新生成或重新上传");
        return;
      }
    } catch {
      toast.error("无法访问文件");
      return;
    }
    setPreview(p);
  }

  /** 逐页图片：逐个触发下载 */
  function downloadEach(images: { id: number; name: string }[]) {
    images.forEach((img, i) => {
      setTimeout(() => {
        const a = document.createElement("a");
        a.href = fileUrl(img.id, true);
        a.download = img.name;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }, i * 400);
    });
  }

  return (
    <div className="flex flex-col gap-4">
      {/* 新建文件（标题由顶栏展示） */}
      <div className="flex items-center justify-end gap-3">
        <button
          onClick={() => createRef.current?.click()}
          disabled={busy}
          className="flex h-8 shrink-0 items-center gap-1 rounded-lg border border-border-subtle bg-white px-2.5 text-[13px] text-content-default shadow-xs transition-colors hover:bg-neutral-50 disabled:opacity-50"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
          新建文件
        </button>
        <input
          ref={createRef}
          type="file"
          hidden
          multiple
          onChange={(e) => {
            if (e.target.files?.length) create(e.target.files);
            e.target.value = "";
          }}
        />
      </div>

      {/* overflow-hidden：白底直角子项会盖住父卡的圆角弧（四角发白），裁进内圆角 */}
      <div className="overflow-hidden rounded-xl border border-border-subtle bg-white">
        {cards.length === 0 ? (
          <div className="px-5 py-12 text-center text-[13px] text-neutral-400">
            还没有文件，点击右上角「新建文件」上传
          </div>
        ) : (
          <div ref={drag.listRef} className="divide-y divide-border-subtle">
            {drag.ordered.map((group) => {
              const rows = groups.get(group)!;
              const source = rows.find((r) => r.kind === "source");
              if (!source) return null;
              const dragThis = drag.isActive(group);
              // 拖动时同一个 DOM 节点原地转为 fixed 跟随指针（节点不能换位，否则 pointer capture 丢失）。
              // position 用内联样式强制 + will-change 提升合成层：fixed 类和长类串合并、节点搬动时的白闪都躲开
              return (
                <Fragment key={group}>
                  <div
                    ref={drag.setCardEl(group)}
                    data-drag-card
                    data-key={group}
                    data-group={group}
                    className={cn(
                      "px-5 py-4 bg-white",
                      dragThis &&
                        "z-50 cursor-grabbing rounded-xl shadow-xl ring-1 ring-black/10",
                    )}
                    style={
                      dragThis
                        ? { position: "fixed", width: drag.width, left: 0, top: 0, willChange: "transform" }
                        : undefined
                    }
                  >
                    <FolderFileGroup
                      group={group}
                      rows={rows}
                      busy={busyIds.has(source.id) || !!progs[String(source.id)]}
                      isDone={!!doneIds[source.id]}
                      cardProg={progs[String(source.id)]}
                      editing={editing}
                      onEditChange={setEditing}
                      onDragHandlePointerDown={(e) => drag.onHandlePointerDown(e, group)}
                      onRename={rename}
                      onReplace={replace}
                      onDerive={derive}
                      onOpenPreview={openPreview}
                      onDownloadEach={downloadEach}
                      onDelete={(id) => setConfirmDelete({ id, group })}
                    />
                  </div>
                  {dragThis ? (
                    <div
                      aria-hidden
                      data-drag-placeholder
                      style={{ height: drag.height }}
                      className="mx-3 my-2 rounded-lg border-2 border-dashed border-border-subtle bg-neutral-50/60"
                    />
                  ) : null}
                </Fragment>
              );
            })}
          </div>
        )}
      </div>

      <FolderPreview preview={preview} onClose={() => setPreview(null)} />

      {/* 删除确认弹窗 */}
      {confirmDelete ? (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-6"
          onClick={() => setConfirmDelete(null)}
          style={{ animation: "fade-in 150ms ease-out" }}
        >
          <div className="absolute inset-0 bg-black/50 backdrop-blur-sm" />
          <div
            className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
            style={{ animation: "modal-in 200ms cubic-bezier(0.16, 1, 0.3, 1)" }}
          >
            <div className="flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
                <Trash2 size={17} />
              </span>
              <div className="min-w-0">
                <div className="text-[14px] font-semibold text-content-emphasis">删除文件组</div>
                <Tooltip>
                  <TooltipTrigger render={<div className="cursor-default truncate text-[12px] text-neutral-500" />}>
                    {confirmDelete.group}
                  </TooltipTrigger>
                  <TooltipContent side="top">{confirmDelete.group}</TooltipContent>
                </Tooltip>
              </div>
            </div>
            <p className="mt-3 text-[12.5px] leading-5 text-neutral-600">
              组内的源文件、PDF 版与逐页图片将一并删除，此操作无法恢复。
            </p>
            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setConfirmDelete(null)}
                className="h-8 rounded-lg border border-border-subtle px-3 text-[12.5px] text-neutral-600 transition-colors hover:bg-neutral-50"
              >
                取消
              </button>
              <button
                onClick={confirmRemove}
                disabled={busyIds.has(confirmDelete.id)}
                className="flex h-8 items-center gap-1.5 rounded-lg bg-red-600 px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-red-700 disabled:opacity-60"
              >
                {busyIds.has(confirmDelete.id) ? (
                  <Loader2 size={13} className="animate-spin" />
                ) : (
                  <Trash2 size={13} />
                )}
                确认删除
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
