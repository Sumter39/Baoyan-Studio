"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Plus, Trash2, Zap } from "lucide-react";
import { FilePreview } from "@/components/file-preview";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, popoverOption } from "@/components/ui/popover";
import {
  addMajor,
  deleteMajor,
  deleteTarget,
  patchMajor,
  patchTarget,
  revalidateTarget,
  type MajorPatch,
} from "@/app/actions";
import { MajorCard } from "@/features/targets/target-detail-major";
import { fileUrl, LinkOpen, type DetailTarget, type FileRow } from "@/features/targets/target-detail-files";
import type { MajorRow } from "@/features/targets/target-rows";
import { CHANNEL_ICON } from "@/features/targets/channel-icons";
import { setPageTitle } from "@/lib/page-title";
import { channelKey } from "@/lib/targets";
import { rememberTargetsRoute, useLastTargetsRoute } from "@/lib/targets-route";
const BACK_ROUTE_LABEL: Record<string, string> = {
  "/targets": "院校总览",
  "/targets/camp": "夏令营",
  "/targets/pre": "预推免",
  "/targets/jiu": "九推",
  "/targets/other": "其它",
};

export function TargetDetail({
  target,
  majors,
  files,
}: {
  target: DetailTarget;
  majors: MajorRow[];
  files: FileRow[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmDel, setConfirmDel] = useState(false);
  const run = (fn: () => Promise<void>) => startTransition(async () => void (await fn()));
  const refresh = () => router.refresh();
  const [preview, setPreview] = useState<FileRow | null>(null);

  // 全空（默认值）的院校直接删，否则必须过确认弹窗
  const targetEmpty = !target.school && !target.link && majors.length === 0;

  // 顶栏标题跟随批次（详情页读数据，挂载时写入全局）
  useEffect(() => {
    setPageTitle({ name: target.channel, icon: CHANNEL_ICON[target.channel] ?? Zap });
    return () => setPageTitle(null);
  }, [target.channel]);

  // 返回目标跟着来源走：从总览（含日历）进来就回总览，从批次进就回该批次
  const pathname = usePathname();
  const lastRoute = useLastTargetsRoute(pathname);
  const fallbackRoute = `/targets/${channelKey(target.channel)}`;
  // 直接打开详情（无来源）时把来源补记成这所院校所属的批次，返回按钮与侧栏高亮保持一致
  useEffect(() => {
    if (lastRoute === null) rememberTargetsRoute(fallbackRoute);
  }, [lastRoute, fallbackRoute]);
  const backHref = lastRoute ?? fallbackRoute;
  const backLabel = BACK_ROUTE_LABEL[backHref] ?? target.channel;

  const del = () =>
    run(async () => {
      await deleteTarget(target.id);
      router.push(`/targets/${channelKey(target.channel)}`);
    });

  return (
    <div className={`flex flex-col gap-3 ${pending ? "opacity-70" : ""} transition-opacity`}>
      <div className="flex items-center gap-2">
        <Link
          href={backHref}
          title={`返回${backLabel}`}
          aria-label={`返回${backLabel}`}
          className="group -ml-2 flex size-8 items-center justify-center rounded-full text-neutral-400 transition-all duration-300 ease-out hover:bg-neutral-100 hover:text-neutral-800"
        >
          <ArrowLeft
            size={16}
            className="transition-transform duration-300 ease-out group-hover:-translate-x-0.5"
          />
        </Link>
        <button
          onClick={() => (targetEmpty ? del() : setConfirmDel(true))}
          className="ml-auto flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600"
        >
          <Trash2 size={11} /> 删除院校
        </button>
      </div>

      <ConfirmDialog
        open={confirmDel}
        title={`删除「${target.school || "未命名院校"}」`}
        subtitle={
          [
            `${majors.length} 个报考专业`,
            target.link ? "已填报名链接" : "",
          ]
            .filter(Boolean)
            .join(" · ") || "尚无数据"
        }
        description="删除后该校及其专业、附件都会一并移除，且无法恢复。"
        onCancel={() => setConfirmDel(false)}
        onConfirm={() => {
          setConfirmDel(false);
          del();
        }}
      />

      {/* 标题：校名 */}
      <input
        defaultValue={target.school}
        placeholder="院校名称"
        onBlur={(e) =>
          e.target.value !== target.school &&
          run(async () => void (await patchTarget(target.id, { school: e.target.value })))
        }
        className="min-w-0 rounded border-b border-transparent bg-transparent pb-0.5 text-xl font-semibold text-content-emphasis outline-none transition-colors hover:border-neutral-200 focus:border-neutral-300"
      />

      {/* 系统报名链接：与「报考专业」同级的分区标题行，链接直接跟在标题后 */}
      <div className="flex items-center gap-2">
        <span className="shrink-0 text-[12px] font-medium text-neutral-700">系统报名链接</span>
        <div className="relative min-w-0 max-w-[420px] flex-1">
          <Input
            defaultValue={target.link}
            onBlur={(e) =>
              e.target.value !== target.link &&
              run(async () => void (await patchTarget(target.id, { link: e.target.value })))
            }
            className="h-9 rounded-md border-border-subtle pr-9 text-[12px] shadow-none"
          />
          {target.link ? <LinkOpen href={target.link} title="报名系统" /> : null}
        </div>
      </div>

      {/* 报考专业 */}
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5">
          <span className="text-[12px] font-medium text-neutral-700">报考专业</span>
          <span className="rounded bg-neutral-100 px-1.5 text-[11px] tabular-nums text-neutral-500">
            {majors.length}
          </span>
        </span>
        <button
          onClick={() => run(async () => void (await addMajor(target.id)))}
          className="flex h-7 shrink-0 items-center gap-1 rounded-lg border border-dashed border-neutral-300 px-2 text-[11px] text-neutral-500 transition-colors hover:border-neutral-400 hover:text-neutral-700"
        >
          <Plus size={11} /> 添加专业
        </button>
      </div>

      {majors.length === 0 ? (
        <div className="rounded-xl border border-dashed border-neutral-200 py-8 text-center text-[12px] text-neutral-400">
          还没有报考专业
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {majors.map((m, i) => (
            <MajorCard
              key={m.id}
              m={m}
              seq={i + 1}
              targetId={target.id}
              files={files.filter((f) => f.majorId === m.id)}
              onPatch={(p) => run(async () => void (await patchMajor(m.id, target.id, p)))}
              onDelete={() => run(async () => void (await deleteMajor(m.id, target.id)))}
              onRefresh={refresh}
            />
          ))}
          <button
            onClick={() => run(async () => void (await addMajor(target.id)))}
            className="flex h-9 items-center justify-center gap-1 rounded-xl border border-dashed border-neutral-300 text-[12px] text-neutral-500 transition-colors hover:border-neutral-400 hover:bg-neutral-50 hover:text-neutral-700"
          >
            <Plus size={13} /> 添加专业
          </button>
        </div>
      )}

      {preview ? (
        <FilePreview
          file={preview}
          url={(download) => fileUrl(preview.id, download)}
          onClose={() => setPreview(null)}
        />
      ) : null}
    </div>
  );
}
