"use client";

import { useRouter } from "next/navigation";
import { Loader2, Plus, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  addAward,
  addExperience,
  deleteAward,
  deleteExperience,
  updateAward,
  updateExperience,
} from "@/app/actions";
import { Input } from "@/components/ui/input";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dropdown, type DropdownSection } from "@/components/ui/dropdown";
import { AWARD_GRID, EXP_GRID } from "@/lib/grids";

const TYPES = ["科研", "竞赛", "项目", "社活"];

const cellInput =
  "h-8 w-full rounded-md border border-input bg-transparent px-2 text-[12.5px] outline-none focus-visible:border-ring";
const cellText = "text-[12.5px] text-content-default";

type AwardData = { id: number; date: string; org: string; content: string; level: string; grade: string; evidence: string };
type ExpData = { id: number; type: string; title: string; period: string; description: string; evidence: string };

async function run(
  fd: FormData,
  action: (fd: FormData) => Promise<void>,
  refresh: () => void,
): Promise<boolean> {
  try {
    await action(fd);
    refresh();
    return true;
  } catch (e) {
    toast.error(e instanceof Error ? e.message : "操作失败");
    return false;
  }
}

const digits = (v: string, max: number) =>
  v.split("").filter((c) => c >= "0" && c <= "9").join("").slice(0, max);

const YM_BOX_COMPACT =
  "h-8 rounded-md border border-input bg-transparent px-1.5 text-left text-[12.5px] outline-none placeholder:text-neutral-400 focus-visible:border-ring";

/** 年月输入：[年框]/[月框]，中间一个 /；未填时框内显示灰色「年」「月」占位。
 *  fill=false：表格紧凑定宽（年 4 位、月 2 位，整组 96px）；fill=true：框撑满所在格子（档案表单用） */
export function YMBoxes({
  y,
  m,
  onY,
  onM,
  fill = false,
}: {
  y: string;
  m: string;
  onY: (v: string) => void;
  onM: (v: string) => void;
  fill?: boolean;
}) {
  if (!fill) {
    return (
      <span className="flex shrink-0 items-center gap-1">
        <Input
          value={y}
          placeholder="年"
          onChange={(e) => onY(digits(e.target.value, 4))}
          className={`${YM_BOX_COMPACT} w-12`}
        />
        <span className="w-2 text-center text-[12.5px] text-neutral-400">/</span>
        <Input
          value={m}
          placeholder="月"
          onChange={(e) => onM(digits(e.target.value, 2))}
          className={`${YM_BOX_COMPACT} w-8`}
        />
      </span>
    );
  }

  const box =
    "h-9 w-full min-w-0 rounded-md border border-border-subtle bg-transparent px-2 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-400 focus-visible:border-neutral-300";
  return (
    <span className="flex h-9 items-center gap-1">
      <span className="min-w-0 flex-[1.4]">
        <Input value={y} placeholder="年" onChange={(e) => onY(digits(e.target.value, 4))} className={box} />
      </span>
      <span className="text-[13px] text-neutral-400">/</span>
      <span className="min-w-0 flex-1">
        <Input value={m} placeholder="月" onChange={(e) => onM(digits(e.target.value, 2))} className={box} />
      </span>
    </span>
  );
}

/** 表单内容签名：用于判断这次提交是不是真的改了东西 */
const sigOf = (fd: FormData) =>
  Array.from(fd.entries())
    .map(([k, v]) => `${k}\u0001${String(v)}`)
    .join("\u0002");

/** 行内自动保存：变更后 800ms 防抖提交整行。
 *  与上次落库的内容一致时直接跳过 —— 冒泡上来但并没有实际改动的 change 事件不应触发写库。 */
function useAutosave(
  formRef: React.RefObject<HTMLFormElement | null>,
  action: (fd: FormData) => Promise<void>,
  refresh: () => void,
  opts?: { skip?: (fd: FormData) => boolean },
) {
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const baseline = useRef<string | null>(null);

  useEffect(() => {
    const form = formRef.current;
    if (form && baseline.current === null) baseline.current = sigOf(new FormData(form));
  }, [formRef]);

  // 卸载时丢弃待执行的保存：删除后行已卸载，迟到的写库请求只剩 500 报错
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const form = formRef.current;
      if (!form) return;
      const fd = new FormData(form);
      if (opts?.skip?.(fd)) return;
      const sig = sigOf(fd);
      if (baseline.current !== null && sig === baseline.current) return;
      if (await run(fd, action, refresh)) baseline.current = sig;
    }, 800);
  };
}

/** 添加中的占位行：点下按钮立刻出现，避免"点了没反应"的空档 */
function PendingRow({ grid }: { grid: string }) {
  return (
    <div
      className={`grid ${grid} items-center gap-2 border-b border-border-subtle/40 px-3 py-2`}
      style={{ animation: "fade-in 160ms ease-out" }}
    >
      {Array.from({ length: 5 }).map((_, i) => (
        <span key={i} className="h-8 animate-pulse rounded-md bg-neutral-100" />
      ))}
      <span className="size-7" />
    </div>
  );
}

/** 底部「添加」：创建一条空行，随后行内编辑自动保存 */
export function AwardAddButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const adding = busy || pending;

  const add = () => {
    if (adding) return;
    setBusy(true);
    startTransition(async () => {
      try {
        await addAward(new FormData());
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "添加失败");
      } finally {
        setBusy(false);
      }
    });
  };

  return (
    <>
      {adding ? <PendingRow grid={AWARD_GRID} /> : null}
      <button
        type="button"
        onClick={add}
        disabled={adding}
        className="flex items-center gap-1 px-3 py-2 text-[12.5px] text-neutral-500 transition-colors hover:text-content-emphasis disabled:cursor-default disabled:text-neutral-400"
      >
        {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
        {adding ? "正在添加…" : "添加奖励"}
      </button>
    </>
  );
}

export function ExperienceAddButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const adding = busy || pending;

  const add = () => {
    if (adding) return;
    setBusy(true);
    startTransition(async () => {
      try {
        await addExperience(new FormData());
        router.refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "添加失败");
      } finally {
        setBusy(false);
      }
    });
  };

  return (
    <>
      {adding ? <PendingRow grid={EXP_GRID} /> : null}
      <button
        type="button"
        onClick={add}
        disabled={adding}
        className="flex items-center gap-1 px-3 py-2 text-[12.5px] text-neutral-500 transition-colors hover:text-content-emphasis disabled:cursor-default disabled:text-neutral-400"
      >
        {adding ? <Loader2 size={12} className="animate-spin" /> : <Plus size={12} />}
        {adding ? "正在添加…" : "添加经历"}
      </button>
    </>
  );
}

/** 获奖级别枚举：下拉可选，允许留空（（无）即清空） */
const AWARD_LEVELS = ["国家级", "国际级", "省级", "校级"];

export function AwardRow({ a, sections }: { a: AwardData; sections: DropdownSection[] }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [y, setY] = useState(a.date.split("-")[0] ?? "");
  const [m, setM] = useState(a.date.split("-")[1] ?? "");
  const [level, setLevel] = useState(a.level);
  const [evidence, setEvidence] = useState(a.evidence);
  const refresh = () => router.refresh();
  // 证据为空时不自动保存（保留红框提示），填了才提交
  const autosave = useAutosave(formRef, updateAward, refresh, {
    skip: (fd) => !String(fd.get("evidence") || "").trim(),
  });

  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** 除用户填的内容外，时间/级别与证据是隐藏字段的状态镜像，一并纳入判空 */
  const isBlankDraft = () => {
    const form = formRef.current;
    if (!form) return false;
    const fd = new FormData(form);
    return ["content", "grade", "org", "date", "evidence"].every(
      (k) => !String(fd.get(k) ?? "").trim(),
    ) && !level;
  };

  const doRemove = async () => {
    setDeleting(true);
    const fd = new FormData();
    fd.set("id", String(a.id));
    const ok = await run(fd, deleteAward, refresh);
    setDeleting(false);
    if (ok) setConfirming(false);
  };

  const askRemove = () => {
    if (isBlankDraft()) void doRemove();
    else setConfirming(true);
  };

  return (
    <>
      <form ref={formRef} onChange={autosave} className={`grid ${AWARD_GRID} items-start gap-2 px-3 py-2`}>
        <input type="hidden" name="id" value={a.id} />
        <input type="hidden" name="date" value={y && m ? `${y}-${m}` : ""} />
        <input type="hidden" name="level" value={level} />
        <input type="hidden" name="evidence" value={evidence} />
        <YMBoxes y={y} m={m} onY={setY} onM={setM} />
        <Input name="content" defaultValue={a.content} title={a.content || undefined} className={`${cellInput} truncate`} />
        <Dropdown
          value={level}
          options={["", ...AWARD_LEVELS]}
          placeholder=""
          onChange={(v) => {
            setLevel(v);
            autosave();
          }}
        />
        <Input name="grade" defaultValue={a.grade} title={a.grade || undefined} className={`${cellInput} truncate`} />
        <Input name="org" defaultValue={a.org} className={cellInput} />
        <Dropdown
          value={evidence}
          sections={sections}
          placeholder=""
          onChange={(v) => {
            setEvidence(v);
            autosave();
          }}
        />
        <button
          type="button"
          onClick={askRemove}
          disabled={deleting}
          title="删除这条奖励"
          className="flex size-7 items-center justify-center justify-self-end rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60"
        >
          {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
        </button>
      </form>
      <ConfirmDialog
        open={confirming}
        title="删除这条奖励"
        subtitle={a.content || "未命名奖励"}
        description="奖励名称、级别、等级、颁奖单位与材料证据将一并删除，此操作无法恢复。"
        busy={deleting}
        onCancel={() => setConfirming(false)}
        onConfirm={doRemove}
      />
    </>
  );
}

export function ExperienceRow({ e, awards }: { e: ExpData; awards: { id: number; content: string }[] }) {
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const seg = (e.period || "").split(" - ");
  const startPart = seg[0] ?? "";
  const isOngoing = seg[1] === "至今";
  const endPart = isOngoing ? "" : seg[1] ?? "";
  const [type, setType] = useState(e.type);
  const [sy, setSy] = useState(startPart.split("-")[0] ?? "");
  const [sm, setSm] = useState(startPart.split("-")[1] ?? "");
  const [ey, setEy] = useState(endPart.split("-")[0] ?? "");
  const [em, setEm] = useState(endPart.split("-")[1] ?? "");
  const [ongoing, setOngoing] = useState(isOngoing);
  const [evidence, setEvidence] = useState(e.evidence);
  const refresh = () => router.refresh();
  const autosave = useAutosave(formRef, updateExperience, refresh);

  // 服务端回传的时间段变了（如外部修正过数据）就跟着对齐，避免状态与库里的值长期分叉
  useEffect(() => {
    const parts = (e.period || "").split(" - ");
    const start = parts[0] ?? "";
    const on = parts[1] === "至今";
    const end = on ? "" : parts[1] ?? "";
    setSy(start.split("-")[0] ?? "");
    setSm(start.split("-")[1] ?? "");
    setEy(end.split("-")[0] ?? "");
    setEm(end.split("-")[1] ?? "");
    setOngoing(on);
    // 只在服务端值变化时同步，不跟随本地输入
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [e.period]);

  // 时间段由状态推导后写进 hidden input：防抖到期读的是最新 DOM 值
  const startVal = sy && sm ? `${sy}-${sm}` : "";
  const endVal = ongoing ? "至今" : ey && em ? `${ey}-${em}` : "";
  const period = startVal ? `${startVal} - ${endVal}` : "";

  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  /** 类型有默认值「科研」，不算内容，不参与判空 */
  const isBlankDraft = () => {
    const form = formRef.current;
    if (!form) return false;
    const fd = new FormData(form);
    return ["title", "description", "period", "evidence"].every(
      (k) => !String(fd.get(k) ?? "").trim(),
    );
  };

  const doRemove = async () => {
    setDeleting(true);
    const fd = new FormData();
    fd.set("id", String(e.id));
    const ok = await run(fd, deleteExperience, refresh);
    setDeleting(false);
    if (ok) setConfirming(false);
  };

  const askRemove = () => {
    if (isBlankDraft()) void doRemove();
    else setConfirming(true);
  };

  return (
    <>
      <form ref={formRef} onChange={autosave} className={`grid ${EXP_GRID} items-start gap-2 px-3 py-2`}>
        <input type="hidden" name="id" value={e.id} />
        <input type="hidden" name="type" value={type} />
        <input type="hidden" name="period" value={period} />
        <input type="hidden" name="evidence" value={evidence} />
        <Dropdown
          value={type}
          options={TYPES}
          placeholder="类型"
          onChange={(v) => {
            setType(v);
            autosave();
          }}
        />
        <Input name="title" defaultValue={e.title} title={e.title || undefined} className={`${cellInput} truncate`} />
        {/* 时间：起止年月；「至今」是行内右端的细边小胶囊，点后原位换成「至今」文字 */}
        <span className="flex items-center gap-1">
          <YMBoxes y={sy} m={sm} onY={setSy} onM={setSm} />
          <span className="flex h-8 items-center text-neutral-400">—</span>
          {ongoing ? (
            <button
              type="button"
              title="点击取消「至今」"
              onClick={() => {
                setOngoing(false);
                autosave();
              }}
              // 宽度与一对年月框一致：48 + / + 32 及间距
              className={`flex h-8 w-[96px] shrink-0 cursor-pointer items-center justify-center rounded-md border border-input bg-transparent text-[12.5px] transition-colors hover:bg-neutral-50 ${cellText}`}
            >
              至今
            </button>
          ) : (
            <>
              <YMBoxes y={ey} m={em} onY={setEy} onM={setEm} />
              <button
                type="button"
                title="标记为持续至今"
                onClick={() => {
                  setOngoing(true);
                  autosave();
                }}
                className="ml-0.5 h-5 shrink-0 cursor-pointer rounded-full border border-neutral-200 bg-neutral-50 px-1.5 text-[9px] font-medium leading-none text-neutral-600 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[background-color,border-color,color,transform] hover:border-neutral-300 hover:bg-neutral-100 hover:text-content-emphasis active:scale-95"
              >
                至今
              </button>
            </>
          )}
        </span>
        <Input name="description" defaultValue={e.description} title={e.description || undefined} className={`${cellInput} truncate`} />
        <Dropdown
          value={evidence}
          options={["", ...awards.map((a) => `奖励库/${a.content}`)]}
          placeholder=""
          onChange={(v) => {
            setEvidence(v);
            autosave();
          }}
        />
        <button
          type="button"
          onClick={askRemove}
          disabled={deleting}
          title="删除这条经历"
          className="flex size-7 items-center justify-center justify-self-end rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-60"
        >
          {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
        </button>
      </form>
    <ConfirmDialog
      open={confirming}
      title="删除这条经历"
      subtitle={e.title || "未命名经历"}
      description="经历名称、时间、说明与关联的奖励引用将一并删除，此操作无法恢复。"
      busy={deleting}
      onCancel={() => setConfirming(false)}
      onConfirm={doRemove}
    />
    </>
  );
}
