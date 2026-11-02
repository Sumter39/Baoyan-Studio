"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Star, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { addAdvisor, deleteAdvisor, patchAdvisor } from "@/app/actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import {
  ADVISOR_STAGES,
  ADVISOR_TITLES,
  RECRUITING,
  stageBarClass,
  type AdvisorRow,
} from "@/lib/advisors";
import { cn } from "@/lib/utils";

export type EditorState =
  | { mode: "new"; school: string; college: string }
  | { mode: "edit"; row: AdvisorRow };

const INPUT =
  "h-9 w-full rounded-md border border-border-subtle bg-white px-2 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400";

const blank = (school: string, college: string): AdvisorRow => ({
  id: 0,
  school,
  college,
  name: "",
  title: "",
  field: "",
  email: "",
  homepage: "",
  recruiting: "名额未知",
  stage: "待联系",
  rating: 0,
  firstAt: "",
  lastAt: "",
  note: "",
  updatedAt: "",
  unanalyzed: 0,
  analyzed: 0,
});

/** 右侧抽屉：新建与编辑共用一套字段，保存后刷新列表 */
export function AdvisorEditor({
  state,
  schools,
  onSaved,
  onClose,
}: {
  state: EditorState;
  /** 已填过的学校，用来做输入联想 */
  schools: string[];
  /** 保存成功后把学校/学院回传给列表，用来展开这一层 */
  onSaved?: (v: { school: string; college: string }) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [confirm, setConfirm] = useState(false);

  const [v, setV] = useState<AdvisorRow>(() =>
    state.mode === "edit" ? state.row : blank(state.school, state.college),
  );
  const set = <K extends keyof AdvisorRow>(key: K, value: AdvisorRow[K]) =>
    setV((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const title = useMemo(
    () => (state.mode === "edit" ? "编辑导师" : "新增导师"),
    [state.mode],
  );

  const save = () => {
    if (!v.name.trim()) {
      toast.error("至少要填导师姓名");
      return;
    }
    start(async () => {
      const payload = {
        school: v.school,
        college: v.college,
        name: v.name,
        title: v.title,
        field: v.field,
        email: v.email,
        homepage: v.homepage,
        recruiting: v.recruiting,
        stage: v.stage,
        rating: v.rating,
        firstAt: v.firstAt,
        lastAt: v.lastAt,
        note: v.note,
      };
      if (state.mode === "edit") await patchAdvisor(state.row.id, payload);
      else await addAdvisor(payload);
      onSaved?.({ school: payload.school, college: payload.college });
      router.refresh();
      onClose();
    });
  };

  const remove = () => {
    if (state.mode !== "edit") return;
    start(async () => {
      await deleteAdvisor(state.row.id);
      router.refresh();
      setConfirm(false);
      onClose();
    });
  };

  return (
    <>
      <div className="fixed inset-0 z-[60] flex justify-end" role="dialog" aria-modal="true">
        <div
          className="absolute inset-0 bg-black/25 backdrop-blur-[1px]"
          onClick={onClose}
          style={{ animation: "fade-in 160ms ease-out" }}
        />
        <aside
          className="relative flex h-full w-full max-w-[460px] flex-col bg-white shadow-[-24px_0_60px_-24px_rgba(16,24,40,0.28)]"
          style={{ animation: "modal-in 220ms cubic-bezier(0.16, 1, 0.3, 1)" }}
        >
          <header className="flex items-center gap-2 border-b border-border-subtle px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-content-emphasis">{title}</div>
              <div className="truncate text-[11.5px] text-neutral-400">
                {[v.school || "未填学校", v.college || "未分学院"].join(" · ")}
              </div>
            </div>
            <button
              onClick={onClose}
              title="关闭"
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={15} />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            <Group title="基本信息">
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="学校">
                  <input
                    className={INPUT}
                    list="advisor-schools"
                    value={v.school}
                    placeholder="如 清华大学"
                    onChange={(e) => set("school", e.target.value)}
                  />
                </Field>
                <Field label="学院">
                  <input
                    className={INPUT}
                    value={v.college}
                    placeholder="如 计算机系"
                    onChange={(e) => set("college", e.target.value)}
                  />
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="姓名">
                  <input
                    className={INPUT}
                    value={v.name}
                    placeholder="导师姓名"
                    autoFocus
                    onChange={(e) => set("name", e.target.value)}
                  />
                </Field>
                <Field label="职称">
                  <input
                    className={INPUT}
                    list="advisor-titles"
                    value={v.title}
                    placeholder="教授 / 副教授…"
                    onChange={(e) => set("title", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="研究方向">
                <input
                  className={INPUT}
                  value={v.field}
                  placeholder="如 多模态大模型、具身智能"
                  onChange={(e) => set("field", e.target.value)}
                />
              </Field>
            </Group>

            <Group title="联系方式">
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="邮箱">
                  <input
                    className={INPUT}
                    value={v.email}
                    placeholder="name@univ.edu.cn"
                    onChange={(e) => set("email", e.target.value)}
                  />
                </Field>
                <Field label="个人主页">
                  <input
                    className={INPUT}
                    value={v.homepage}
                    placeholder="https://"
                    onChange={(e) => set("homepage", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="招生情况">
                <Chips
                  value={v.recruiting}
                  options={RECRUITING.map((r) => r.key)}
                  onChange={(x) => set("recruiting", x)}
                />
              </Field>
            </Group>

            <Group title="套磁进度">
              <Field label="进度">
                <Chips
                  value={v.stage}
                  options={ADVISOR_STAGES.map((s) => s.key)}
                  dot={(x) => stageBarClass(x)}
                  onChange={(x) => set("stage", x)}
                />
              </Field>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="首次联系">
                  <input
                    type="date"
                    className={INPUT}
                    value={v.firstAt}
                    onChange={(e) => set("firstAt", e.target.value)}
                  />
                </Field>
                <Field label="最近跟进">
                  <input
                    type="date"
                    className={INPUT}
                    value={v.lastAt}
                    onChange={(e) => set("lastAt", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="意向度">
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      title={`${n} 星`}
                      onClick={() => set("rating", v.rating === n ? 0 : n)}
                      className="rounded p-0.5 transition-transform hover:scale-110"
                    >
                      <Star
                        size={16}
                        className={
                          n <= v.rating
                            ? "fill-amber-400 text-amber-400"
                            : "text-neutral-300 hover:text-neutral-400"
                        }
                      />
                    </button>
                  ))}
                  {v.rating > 0 ? (
                    <button
                      type="button"
                      onClick={() => set("rating", 0)}
                      className="ml-1 text-[11px] text-neutral-400 hover:text-neutral-600"
                    >
                      清除
                    </button>
                  ) : null}
                </div>
              </Field>
            </Group>

            <Group title="备注">
              <textarea
                className="min-h-[96px] w-full resize-y rounded-md border border-border-subtle bg-white px-2 py-1.5 text-[13px] leading-5 text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus:border-neutral-400"
                value={v.note}
                placeholder="读过的论文、邮件里提过的点、对方的承诺…"
                onChange={(e) => set("note", e.target.value)}
              />
            </Group>
          </div>

          <footer className="flex items-center gap-2 border-t border-border-subtle px-4 py-3">
            {state.mode === "edit" ? (
              <button
                onClick={() => setConfirm(true)}
                className="flex h-9 items-center gap-1.5 rounded-md px-2 text-[12.5px] text-neutral-500 transition-colors hover:bg-red-50 hover:text-red-600"
              >
                <Trash2 size={13} /> 删除
              </button>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              <button
                onClick={onClose}
                className="h-9 rounded-md px-3 text-[12.5px] text-neutral-600 transition-colors hover:bg-neutral-100"
              >
                取消
              </button>
              <button
                onClick={save}
                disabled={busy}
                className="flex h-9 items-center gap-1.5 rounded-md bg-neutral-900 px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-neutral-800 disabled:opacity-60"
              >
                {busy ? <Loader2 size={13} className="animate-spin" /> : null}
                保存
              </button>
            </div>
          </footer>
        </aside>
      </div>

      {/* 学校与职称的联想下拉，值来自已有数据 */}
      <datalist id="advisor-schools">
        {schools.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      <datalist id="advisor-titles">
        {ADVISOR_TITLES.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <ConfirmDialog
        open={confirm}
        title="删除这位导师？"
        subtitle={v.name}
        description="记录会直接从导师库移除，不能恢复。"
        busy={busy}
        onCancel={() => setConfirm(false)}
        onConfirm={remove}
      />
    </>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mb-5">
      <div className="mb-2 text-[11px] font-medium tracking-wide text-neutral-400">{title}</div>
      <div className="flex flex-col gap-2.5">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11.5px] text-neutral-500">{label}</span>
      {children}
    </label>
  );
}

function Chips({
  value,
  options,
  onChange,
  dot,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
  dot?: (key: string) => string;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const active = o === value;
        return (
          <button
            key={o}
            type="button"
            onClick={() => onChange(active ? "" : o)}
            className={cn(
              "flex items-center gap-1.5 rounded-md border px-2 py-1 text-[12px] transition-colors duration-200",
              active
                ? "border-neutral-900 bg-neutral-900 text-white"
                : "border-border-subtle text-neutral-600 hover:border-neutral-300 hover:bg-neutral-50",
            )}
          >
            {dot ? (
              <span
                className={cn("size-1.5 rounded-full", active ? "bg-white/80" : dot(o))}
              />
            ) : null}
            {o}
          </button>
        );
      })}
    </div>
  );
}
