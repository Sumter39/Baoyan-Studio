"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Star, Trash2, X } from "lucide-react";
import { addAdvisor, deleteAdvisor, patchAdvisor } from "@/app/actions";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dropdown, LockedSlot } from "@/components/ui/dropdown";
import {
  RECRUITING,
  type AdvisorRow,
} from "@/lib/advisors";
import { cn } from "@/lib/utils";

export type EditorState =
  | { mode: "new"; school: string; college: string }
  | { mode: "edit"; row: AdvisorRow };

const INPUT =
  "h-9 w-full rounded-md border border-border-subtle bg-white px-2 text-[13px] text-content-default outline-none transition-colors hover:border-neutral-300 focus:border-neutral-400";

/** 必填项冒红时的红框（盖过默认边框与 hover/focus 灰） */
const INPUT_INVALID = "border-red-400 hover:border-red-400 focus:border-red-400";

/** 新增导师的草稿持久化键：退出抽屉再进来不丢已填内容 */
const DRAFT_KEY = "advisor-new-draft";

/** 草稿只存用户可填的字段 */
const draftOf = (v: AdvisorRow) => ({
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
});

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
  colleges,
  onSaved,
  onClose,
}: {
  state: EditorState;
  /** 已填过的学校，用来做输入联想 */
  schools: string[];
  /** 学校 → 已有学院清单，学院下拉按所选学校级联 */
  colleges: Record<string, string[]>;
  /** 保存成功后把学校/学院回传给列表，用来展开这一层 */
  onSaved?: (v: { school: string; college: string }) => void;
  onClose: () => void;
}) {
  const router = useRouter();
  const [busy, start] = useTransition();
  const [confirm, setConfirm] = useState(false);
  /** 必填项的行内红提示（保存未过时点亮，重新输入即清除） */
  const [errors, setErrors] = useState<{ school?: string; college?: string; name?: string }>({});

  const [v, setV] = useState<AdvisorRow>(() => {
    if (state.mode === "edit") return state.row;
    // 新增模式恢复上次没保存的草稿，退出再进来不丢
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (raw) return { ...blank(state.school, state.college), ...JSON.parse(raw) };
    } catch {}
    return blank(state.school, state.college);
  });
  const set = <K extends keyof AdvisorRow>(key: K, value: AdvisorRow[K]) => {
    setV((prev) => ({ ...prev, [key]: value }));
    if (key === "school" || key === "college" || key === "name") {
      const k = key as "school" | "college" | "name";
      setErrors((prev) => (prev[k] ? { ...prev, [k]: undefined } : prev));
    }
  };

  // 新增模式：草稿随输入实时落盘
  useEffect(() => {
    if (state.mode !== "new") return;
    localStorage.setItem(DRAFT_KEY, JSON.stringify(draftOf(v)));
  }, [state.mode, v]);

  // 学校选项 = 导师库已有的学校；自定义值只落在表单里（框上原样显示），不回填进清单
  const schoolOptions = useMemo(
    () => schools.map((s) => ({ value: s, label: s })),
    [schools],
  );
  /** 所选学校下已有的学院清单（同样不回填当前值） */
  const collegesOf = (school: string) => colleges[school.trim()] ?? [];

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
    const bad = {
      school: v.school.trim() ? undefined : "请填写学校",
      college: v.college.trim() || !v.school.trim() ? undefined : "请填写学院",
      name: v.name.trim() ? undefined : "请填写姓名",
    };
    if (bad.school || bad.college || bad.name) {
      setErrors(bad);
      return;
    }
    setErrors({});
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
      else {
        await addAdvisor(payload);
        localStorage.removeItem(DRAFT_KEY);
      }
      onSaved?.({ school: payload.school, college: payload.college });
      router.refresh();
      onClose();
    });
  };

  /** 新增模式的重置：清空草稿与必填提示，回到打开时的预填状态 */
  const reset = () => {
    if (state.mode !== "new") return;
    localStorage.removeItem(DRAFT_KEY);
    setErrors({});
    setV(blank(state.school, state.college));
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
          <header className="flex items-center gap-2 border-b border-border-subtle px-5 py-3.5">
            <div className="min-w-0 flex-1">
              <div className="text-[14px] font-semibold text-content-emphasis">{title}</div>
            </div>
            <button
              onClick={onClose}
              title="关闭"
              className="flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-neutral-800"
            >
              <X size={15} />
            </button>
          </header>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            <Group title="基本信息">
              <div className="grid grid-cols-2 gap-3">
                <Field label="学校" required error={errors.school}>
                  <Dropdown
                    value={v.school}
                    onChange={(x) => {
                      set("school", x);
                      // 级联：换学校后原学院不属于该校的，一并清掉
                      if (v.college.trim() && !(colleges[x.trim()] ?? []).includes(v.college.trim())) {
                        set("college", "");
                      }
                    }}
                    options={schoolOptions}
                    searchable
                    allowCustom
                    invalid={!!errors.school}
                    placeholder=""
                  />
                </Field>
                <Field label="学院" required error={errors.college}>
                  {v.school.trim() ? (
                    <Dropdown
                      value={v.college}
                      onChange={(x) => set("college", x)}
                      options={collegesOf(v.school)}
                      searchable
                      allowCustom
                      invalid={!!errors.college}
                      placeholder=""
                    />
                  ) : (
                    <LockedSlot />
                  )}
                </Field>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="姓名" required error={errors.name}>
                  <input
                    className={cn(INPUT, errors.name && INPUT_INVALID)}
                    value={v.name}
                    autoFocus
                    onChange={(e) => set("name", e.target.value)}
                  />
                </Field>
                <Field label="职称">
                  <input
                    className={INPUT}
                    value={v.title}
                    onChange={(e) => set("title", e.target.value)}
                  />
                </Field>
              </div>
              <Field label="研究方向">
                <input
                  className={INPUT}
                  value={v.field}
                  onChange={(e) => set("field", e.target.value)}
                />
              </Field>
            </Group>

            <Group title="联系方式">
              <div className="grid grid-cols-2 gap-3">
                <Field label="邮箱">
                  <input
                    className={INPUT}
                    value={v.email}
                    onChange={(e) => set("email", e.target.value)}
                  />
                </Field>
                <Field label="个人主页">
                  <input
                    className={INPUT}
                    value={v.homepage}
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
              <div className="grid grid-cols-2 gap-3">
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
                className="min-h-[120px] w-full resize-y rounded-md border border-border-subtle bg-white px-2 py-1.5 text-[13px] leading-5 text-content-default outline-none transition-colors hover:border-neutral-300 focus:border-neutral-400"
                value={v.note}
                onChange={(e) => set("note", e.target.value)}
              />
            </Group>
          </div>

          <footer className="flex items-center gap-2 border-t border-border-subtle px-5 py-3.5">
            {state.mode === "edit" ? (
              <button
                onClick={() => setConfirm(true)}
                className="flex h-8 items-center gap-1.5 rounded-md border border-red-200 bg-red-50 px-3 text-[12.5px] font-medium text-red-600 transition-colors hover:bg-red-100"
              >
                <Trash2 size={13} /> 删除
              </button>
            ) : null}
            <div className="ml-auto flex items-center gap-2">
              {state.mode === "new" ? (
                <button
                  onClick={reset}
                  title="清空"
                  className="h-9 rounded-md bg-red-600 px-3.5 text-[12.5px] font-medium text-white transition-colors hover:bg-red-700"
                >
                  重置
                </button>
              ) : (
                <button
                  onClick={onClose}
                  className="h-9 rounded-md px-3 text-[12.5px] text-neutral-600 transition-colors hover:bg-neutral-100"
                >
                  取消
                </button>
              )}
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
    <section className="mb-7">
      {/* 分组标题是上层级：比字段标签大半号、更粗、更深；组间距 mb-6 也要大于组内 gap-2.5 */}
      <div className="mb-3 text-[12.5px] font-semibold text-neutral-700">{title}</div>
      <div className="flex flex-col gap-3">{children}</div>
    </section>
  );
}

function Field({
  label,
  required,
  error,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[11px] text-neutral-400">
        {label} {required ? <span className="text-red-500">*</span> : null}
      </span>
      {children}
      {error ? <span className="text-[11px] text-red-500">{error}</span> : null}
    </label>
  );
}

function Chips({
  value,
  options,
  onChange,
}: {
  value: string;
  options: readonly string[];
  onChange: (v: string) => void;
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
            {o}
          </button>
        );
      })}
    </div>
  );
}
