"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import pcaJson from "china-division/dist/pca-code.json";
import hmtJson from "china-division/dist/HK-MO-TW.json";
import { saveProfile } from "@/app/actions";
import {
  FAMILY_FIELDS,
  STUDY_WORK_FIELDS,
  parseRows,
  type FamilyRow,
  type StudyWorkRow,
} from "@/lib/profile-rows";
import { Archive, Gauge, GraduationCap, Users } from "lucide-react";
import { IconResume, IconUser } from "@/components/icons";
import { TrashIcon } from "@/features/profile/trash-icon";
import { PopConfirm } from "@/components/ui/popconfirm";
import { Dropdown } from "@/components/ui/dropdown";
import { YMBoxes } from "@/components/lib-rows";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

type ProfileData = {
  name: string;
  gender: string;
  ethnicity: string;
  birthDate: string;
  hometown: string;
  politicalStatus: string;
  phone: string;
  email: string;
  school: string;
  college: string;
  major: string;
  degree: string;
  enrollYear: string;
  graduationYear: string;
  gpa: string;
  gpaScale: string;
  rank: string;
  rankTotal: string;
  rankAll: string;
  rankAllTotal: string;
  cet4: string;
  cet6: string;
  ielts: string;
  toefl: string;
  gre: string;
  archiveRegion: string;
  archiveUnit: string;
  archiveUnitAddress: string;
  archiveUnitZip: string;
  householdRegion: string;
  householdAddress: string;
  mailingAddress: string;
  mailingAddressZip: string;
  family: string;
  studyWork: string;
};

const ETHNICITIES = [
  "汉族", "蒙古族", "回族", "藏族", "维吾尔族", "苗族", "彝族", "壮族", "布依族",
  "朝鲜族", "满族", "侗族", "瑶族", "白族", "土家族", "哈尼族", "哈萨克族", "傣族",
  "黎族", "傈僳族", "佤族", "畲族", "高山族", "拉祜族", "水族", "东乡族", "纳西族",
  "景颇族", "柯尔克孜族", "土族", "达斡尔族", "仫佬族", "羌族", "布朗族", "撒拉族",
  "毛南族", "仡佬族", "锡伯族", "阿昌族", "普米族", "塔吉克族", "怒族", "乌孜别克族",
  "俄罗斯族", "鄂温克族", "德昂族", "保安族", "裕固族", "京族", "塔塔尔族", "独龙族",
  "鄂伦春族", "赫哲族", "门巴族", "珞巴族", "基诺族",
];

const POLITICAL_STATUSES = ["中共党员", "中共预备党员", "共青团员", "群众"];

type DivNode = { code: string; name: string; children?: DivNode[] };

const PCA: DivNode[] = [
  ...(pcaJson as unknown as DivNode[]),
  ...Object.entries(hmtJson as Record<string, Record<string, string[]>>).map(
    ([prov, cities]) => ({
      code: prov,
      name: prov,
      children: Object.entries(cities).map(([city, districts]) => ({
        code: city,
        name: city,
        children: districts.map((dName) => ({ code: dName, name: dName })),
      })),
    }),
  ),
];

function RegionPicker({
  name,
  defaultValue,
  onChange,
}: {
  name: string;
  defaultValue: string;
  onChange: () => void;
}) {
  // 存储格式为 省/市/县 名字拼接（可缺段）
  const [initP = "", initC = "", initD = ""] = defaultValue.split("/");
  const init = { p: initP, c: initC, d: initD };

  const [p, setP] = useState(init.p);
  const [c, setC] = useState(init.c);
  const [d, setD] = useState(init.d);

  const prov = PCA.find((n) => n.name === p);
  const city = prov?.children?.find((n) => n.name === c);

  return (
    <div className="flex gap-2">
      <input type="hidden" name={name} value={[p, c, d].filter(Boolean).join("/")} />
      <Dropdown
        value={p}
        options={PCA.map((n) => n.name)}
        placeholder="省"
        onChange={(v) => {
          setP(v);
          setC("");
          setD("");
          onChange();
        }}
      />
      <Dropdown
        value={c}
        options={prov?.children?.map((n) => n.name) ?? []}
        placeholder="市"
        disabled={!prov}
        onChange={(v) => {
          setC(v);
          setD("");
          onChange();
        }}
      />
      <Dropdown
        value={d}
        options={city?.children?.map((n) => n.name) ?? []}
        placeholder="县"
        disabled={!city}
        onChange={(v) => {
          setD(v);
          onChange();
        }}
      />
    </div>
  );
}

/** 出生年月：年月复合输入，存储格式 YYYY-MM */
function BirthDateInput({ value, onChange }: { value: string; onChange: () => void }) {
  const [y, setY] = useState(value.split("-")[0]);
  const [m, setM] = useState(value.split("-")[1] ?? "");
  return (
    <div>
      <input type="hidden" name="birthDate" value={y && m ? `${y}-${m}` : ""} />
      <YMBoxes
        fill
        y={y}
        m={m}
        onY={(v) => {
          setY(v);
          onChange();
        }}
        onM={(v) => {
          setM(v);
          onChange();
        }}
      />
    </div>
  );
}

function SelectField({
  label,
  name,
  options,
  defaultValue,
  required,
  onChange,
}: {
  label: string;
  name: string;
  options: string[];
  defaultValue?: string;
  required?: boolean;
  onChange: () => void;
}) {
  const [value, setValue] = useState(defaultValue ?? "");
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-neutral-600">
        <span>
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </span>
      </Label>
      <input type="hidden" name={name} value={value} />
      <Dropdown
        value={value}
        options={options}
        placeholder="请选择"
        onChange={(v) => {
          setValue(v);
          onChange();
        }}
      />
    </div>
  );
}


/** 只留数字、可选上限钳制；直接改写 input 值 */
function sanitizeNum(
  e: React.ChangeEvent<HTMLInputElement>,
  len: number,
  clamp?: number,
) {
  let d = e.target.value.replace(/\D/g, "").slice(0, len);
  if (clamp && d !== "" && parseInt(d, 10) > clamp) d = String(clamp);
  e.target.value = d;
}

function Field({
  label,
  name,
  defaultValue,
  placeholder,
  required,
  numeric,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  /** 位数与可选上限；启用后只允许数字且不为 0 开头 */
  numeric?: { len: number; clamp?: number };
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-neutral-600">
        <span>
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </span>
      </Label>
      <Input
        name={name}
        inputMode={numeric ? "numeric" : undefined}
        defaultValue={defaultValue ?? ""}
        placeholder={placeholder}
        onChange={numeric ? (e) => sanitizeNum(e, numeric.len, numeric.clamp) : undefined}
        className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
      />
    </div>
  );
}

function Pair({
  label,
  left,
  right,
  required,
}: {
  label: string;
  left: { name: string; value: string };
  right: { name: string; value: string };
  required?: boolean;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-neutral-600">
        <span>
          {label}
          {required ? <span className="ml-0.5 text-rose-500">*</span> : null}
        </span>
      </Label>
      <div className="flex items-center gap-1.5">
        <Input
          name={left.name}
          defaultValue={left.value}
          className="h-9 min-w-0 flex-1 rounded-md border-border-subtle text-[13px] shadow-none"
        />
        <span className="text-neutral-400">/</span>
        <Input
          name={right.name}
          defaultValue={right.value}
          className="h-9 min-w-0 flex-1 rounded-md border-border-subtle text-[13px] shadow-none"
        />
      </div>
    </div>
  );
}

/** 表格列定义：key 即数据键，label 仅作表头 */
type Column<T> = {
  key: keyof T & string;
  label: string;
  headerClass?: string;
  numeric?: boolean;
  /** 年月复合输入（框/框），存储格式 YYYY-M */
  ym?: boolean;
};

/** 拼接 年-月，空段自动略过 */
const joinYM = (a: string, b: string) => [a, b].filter(Boolean).join("-");

const CELL =
  "h-9 w-full rounded-md border border-border-subtle bg-transparent px-2 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-neutral-300 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50";

const ROW_DEL_BTN =
  "group flex size-7 items-center justify-center rounded-md text-neutral-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:pointer-events-none disabled:opacity-40";

/**
 * 行内编辑表格：整表序列化为 JSON 写入 hidden input，跟随表单自动保存。
 * 自身不提交，rows 变化后回调 onChange 交给外层防抖。
 */
function EditableTable<T extends Record<string, string>>({
  name,
  columns,
  blank,
  defaultValue,
  emptyText,
  addText,
  onChange,
}: {
  name: string;
  columns: Column<T>[];
  blank: T;
  defaultValue: T[];
  emptyText: string;
  addText: string;
  onChange: () => void;
}) {
  const [rows, setRows] = useState<T[]>(defaultValue);
  // 用引用比较识别真实编辑：StrictMode 下 effect 双执行，ref 布尔守卫会把第二次 mount 误判成编辑
  const prevRows = useRef<T[]>(defaultValue);

  // 删除先播 160ms 退场再真正移除；期间锁住其它删除钮，避免索引错位
  const [removing, setRemoving] = useState<number | null>(null);
  const removeTimer = useRef<number | null>(null);
  useEffect(
    () => () => {
      if (removeTimer.current !== null) window.clearTimeout(removeTimer.current);
    },
    [],
  );

  const removeRow = (i: number) => {
    if (removing !== null) return;
    setRemoving(i);
    removeTimer.current = window.setTimeout(() => {
      setRows((prev) => prev.filter((_, idx) => idx !== i));
      setRemoving(null);
      removeTimer.current = null;
    }, 160);
  };

  useEffect(() => {
    if (prevRows.current === rows) return;
    prevRows.current = rows;
    onChange();
    // onChange 每次渲染都是新引用，故意不进依赖，只跟随 rows 变化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows]);

  const patch = (i: number, key: string, value: string) =>
    setRows((prev) => prev.map((r, idx) => (idx === i ? { ...r, [key]: value } : r)));

  return (
    <div>
      <input type="hidden" name={name} value={JSON.stringify(rows)} />
      <div className="overflow-x-auto">
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-border-subtle bg-neutral-50/60 text-left text-xs text-neutral-500">
              {columns.map((c) => (
                <th key={c.key} className={`${c.headerClass ?? ""} py-2 pl-[13px] pr-1 font-medium`}>
                  {c.label}
                </th>
              ))}
              <th className="w-14 px-1 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length + 1} className="px-3 py-6 text-center text-xs text-neutral-400">
                  {emptyText}
                </td>
              </tr>
            ) : (
              rows.map((row, i) => {
                // 任一字段有值（含日期）就必须确认，空行直接删
                const filled = columns.some((c) => row[c.key]?.trim());
                return (
                <tr
                  key={i}
                  className={`border-b border-border-subtle last:border-0 ${
                    removing === i ? "row-leaving" : ""
                  }`}
                >
                  {columns.map((c) => (
                    <td key={c.key} className={c.ym ? "py-1 pl-1 pr-4" : "px-1 py-1"}>
                      {c.ym ? (
                        <YMBoxes
                          fill
                          y={row[c.key].split("-")[0]}
                          m={row[c.key].split("-")[1] ?? ""}
                          onY={(v) => patch(i, c.key, joinYM(v, row[c.key].split("-")[1] ?? ""))}
                          onM={(v) => patch(i, c.key, joinYM(row[c.key].split("-")[0], v))}
                        />
                      ) : (
                        <input
                          value={row[c.key]}
                          placeholder={c.label}
                          autoComplete="off"
                          inputMode={c.numeric ? "numeric" : undefined}
                          onChange={(e) => patch(i, c.key, e.target.value)}
                          className={CELL}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-1 py-1">
                    <div className="flex justify-center">
                      {removing !== null ? (
                        <button
                          type="button"
                          disabled
                          aria-label="删除这一行"
                          className={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} />
                        </button>
                      ) : filled ? (
                        <PopConfirm
                          title="删除内容无法恢复"
                          side={i === rows.length - 1 ? "top" : "bottom"}
                          onConfirm={() => removeRow(i)}
                          triggerTitle="删除这一行"
                          triggerClass={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} className="transition-transform duration-200 ease-out group-active:scale-90" />
                        </PopConfirm>
                      ) : (
                        <button
                          type="button"
                          onClick={() => removeRow(i)}
                          aria-label="删除这一行"
                          className={ROW_DEL_BTN}
                        >
                          <TrashIcon size={13} className="transition-transform duration-200 ease-out group-active:scale-90" />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="border-t border-border-subtle px-3 py-2">
        <button
          type="button"
          onClick={() => setRows((prev) => [...prev, { ...blank }])}
          className="rounded-md px-2 py-1 text-xs font-medium text-neutral-600 transition-colors hover:bg-neutral-100 hover:text-content-emphasis"
        >
          {addText}
        </button>
      </div>
    </div>
  );
}

const FAMILY_COLUMNS: Column<FamilyRow>[] = [
  { key: "name", label: "姓名", headerClass: "w-32" },
  { key: "relation", label: "关系", headerClass: "w-32" },
  { key: "phone", label: "电话", headerClass: "w-40", numeric: true },
  { key: "address", label: "地址" },
];

/** 家庭成员：整表存 Profile.family */
function FamilyEditor({ defaultValue, onChange }: { defaultValue: FamilyRow[]; onChange: () => void }) {
  return (
    <EditableTable<FamilyRow>
      name="family"
      columns={FAMILY_COLUMNS}
      blank={{ name: "", relation: "", phone: "", address: "" }}
      defaultValue={defaultValue}
      emptyText="暂无成员，点击下方「添加成员」"
      addText="+ 添加成员"
      onChange={onChange}
    />
  );
}

const STUDY_WORK_COLUMNS: Column<StudyWorkRow>[] = [
  { key: "start", label: "起始时间", headerClass: "w-44", ym: true },
  { key: "end", label: "结束时间", headerClass: "w-44", ym: true },
  { key: "org", label: "学校或工作单位" },
  { key: "role", label: "担任职务", headerClass: "w-32" },
];

/** 学习和工作经历：整表存 Profile.studyWork */
function StudyWorkEditor({
  defaultValue,
  onChange,
}: {
  defaultValue: StudyWorkRow[];
  onChange: () => void;
}) {
  return (
    <EditableTable<StudyWorkRow>
      name="studyWork"
      columns={STUDY_WORK_COLUMNS}
      blank={{ start: "", end: "", org: "", role: "" }}
      defaultValue={defaultValue}
      emptyText="暂无经历，点击下方「添加经历」"
      addText="+ 添加经历"
      onChange={onChange}
    />
  );
}

export function ProfileForm({ profile }: { profile: ProfileData }) {
  const formRef = useRef<HTMLFormElement>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 滚动同步：广播当前可视分区，供侧栏抽屉高亮
  useEffect(() => {
    const container = document.querySelector("[data-scroll-root]");
    if (!container) return;
    const root = container as HTMLElement;
    const ids = ["basic", "education", "studyWork", "archive", "family", "scores", "honors"];
    const update = () => {
      const top = container.getBoundingClientRect().top;
      let current = "";
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top - top <= 140) current = id;
      }
      window.dispatchEvent(new CustomEvent("profile:section", { detail: { id: current, source: "spy" } }));
    };
    // 滚动位置记忆：滚动中 200ms 节流落盘，点走瞬间（捕获阶段，先于换页）补存精确值；
    // 卸载清理里存不得——换页先把长内容换成短页，容器 scrollTop 已被浏览器钳回 0
    const saveScroll = () => localStorage.setItem("profile-scroll", String(root.scrollTop));
    let lastSave = 0;
    const onScroll = () => {
      update();
      const now = performance.now();
      if (now - lastSave > 200) {
        lastSave = now;
        saveScroll();
      }
    };
    update();
    // 带 hash 进入（如 /profile#honors）时浏览器先跳到位，NavPanel 可能还没监听——补两拍确保首帧高亮
    requestAnimationFrame(update);
    const t = setTimeout(update, 250);
    container.addEventListener("scroll", onScroll, { passive: true });
    container.addEventListener("click", saveScroll, { capture: true });
    // 位置记忆：无 hash 进入时恢复上次滚动位置（精确像素），没有滚动记忆才退回上次所在分区
    if (!window.location.hash) {
      const saved = localStorage.getItem("profile-scroll");
      const n = saved ? Number(saved) : NaN;
      if (Number.isFinite(n)) root.scrollTop = n;
      else {
        const last = localStorage.getItem("profile-anchor");
        const el = last ? document.getElementById(last) : null;
        if (el) {
          const margin = parseFloat(getComputedStyle(el).scrollMarginTop || "0") || 0;
          root.scrollTop += el.getBoundingClientRect().top - root.getBoundingClientRect().top - margin;
        }
      }
    }
    return () => {
      clearTimeout(t);
      container.removeEventListener("scroll", onScroll);
      container.removeEventListener("click", saveScroll, { capture: true });
    };
  }, []);
  const [pending, startTransition] = useTransition();
  const [savedAt, setSavedAt] = useState<string | null>(null);

  const scheduleSave = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      if (!formRef.current) return;
      const fd = new FormData(formRef.current);
      startTransition(async () => {
        await saveProfile(fd);
        setSavedAt(
          new Date().toLocaleTimeString("zh-CN", {
            hour: "2-digit",
            minute: "2-digit",
          }),
        );
      });
    }, 800);
  };

  return (
    <>
      <form ref={formRef} onChange={scheduleSave} className="flex flex-col gap-8">
        <Section id="basic" title="基本信息" icon={IconUser}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="姓名" name="name" defaultValue={profile.name} required />
            <SelectField label="性别" name="gender" options={["男", "女"]} defaultValue={profile.gender} required onChange={scheduleSave} />
            <SelectField label="民族" name="ethnicity" options={ETHNICITIES} defaultValue={profile.ethnicity} required onChange={scheduleSave} />
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-neutral-600">
                <span>
                  出生年月
                  <span className="ml-0.5 text-rose-500">*</span>
                </span>
              </Label>
              <BirthDateInput value={profile.birthDate ?? ""} onChange={scheduleSave} />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-neutral-600">
                <span>
                  籍贯
                  <span className="ml-0.5 text-rose-500">*</span>
                </span>
              </Label>
              <RegionPicker name="hometown" defaultValue={profile.hometown} onChange={scheduleSave} />
            </div>
            <SelectField
              label="政治面貌"
              name="politicalStatus"
              options={POLITICAL_STATUSES}
              defaultValue={profile.politicalStatus}
              required
              onChange={scheduleSave}
            />
            <Field label="手机号" name="phone" defaultValue={profile.phone} required />
            <Field label="邮箱" name="email" defaultValue={profile.email} required />
            <div className="sm:col-span-2">
              <Field
                label="通讯地址"
                name="mailingAddress"
                defaultValue={profile.mailingAddress}
                placeholder="省 / 市 / 区 + 街道门牌号，用于寄送录取通知书"
                required
              />
            </div>
            <Field
              label="通讯地址邮政编码"
              name="mailingAddressZip"
              defaultValue={profile.mailingAddressZip}
              required
              numeric={{ len: 6 }}
            />
          </div>
        </Section>

        <Section id="education" title="教育背景" icon={GraduationCap}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="学校" name="school" defaultValue={profile.school} required />
            <Field label="学院" name="college" defaultValue={profile.college} />
            <Field label="专业" name="major" defaultValue={profile.major} required />
            <Field label="学历层次" name="degree" defaultValue={profile.degree} required />
            <Field label="入学年份" name="enrollYear" defaultValue={profile.enrollYear} required numeric={{ len: 4 }} />
            <Field
              label="预计毕业"
              name="graduationYear"
              defaultValue={profile.graduationYear}
              required
              numeric={{ len: 4 }}
            />
          </div>
        </Section>

        <Section id="studyWork" title="学习和工作经历" icon={IconResume}>
          <StudyWorkEditor defaultValue={parseRows<StudyWorkRow>(profile.studyWork, STUDY_WORK_FIELDS)} onChange={scheduleSave} />
        </Section>

        <Section id="archive" title="档案与户籍" icon={Archive}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-neutral-600">
                <span>档案所在地</span>
              </Label>
              <RegionPicker
                name="archiveRegion"
                defaultValue={profile.archiveRegion}
                onChange={scheduleSave}
              />
            </div>
            <Field
              label="档案所在单位"
              name="archiveUnit"
              defaultValue={profile.archiveUnit}
            />
            <Field
              label="单位邮政编码"
              name="archiveUnitZip"
              defaultValue={profile.archiveUnitZip}
              numeric={{ len: 6 }}
            />
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label className="text-xs font-medium text-neutral-600">
                <span>档案所在单位地址</span>
              </Label>
              <Input
                name="archiveUnitAddress"
                defaultValue={profile.archiveUnitAddress}
                placeholder="省 / 市 / 区 + 详细门牌与科室"
                className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
              />
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs font-medium text-neutral-600">
                <span>户口所在地</span>
              </Label>
              <RegionPicker
                name="householdRegion"
                defaultValue={profile.householdRegion}
                onChange={scheduleSave}
              />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label className="text-xs font-medium text-neutral-600">
                <span>户口所在地详细地址</span>
              </Label>
              <Input
                name="householdAddress"
                defaultValue={profile.householdAddress}
                placeholder="街道门牌号"
                className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
              />
            </div>
          </div>
        </Section>

        <Section id="family" title="家庭主要成员" icon={Users}>
          <FamilyEditor defaultValue={parseRows<FamilyRow>(profile.family, FAMILY_FIELDS)} onChange={scheduleSave} />
        </Section>

        <Section id="scores" title="学习成绩" icon={Gauge}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <Pair
              label="GPA"
              required
              left={{ name: "gpa", value: profile.gpa }}
              right={{ name: "gpaScale", value: profile.gpaScale }}
            />
            <Pair
              label="绩点排名"
              required
              left={{ name: "rank", value: profile.rank }}
              right={{ name: "rankTotal", value: profile.rankTotal }}
            />
            <Pair
              label="综合排名"
              left={{ name: "rankAll", value: profile.rankAll }}
              right={{ name: "rankAllTotal", value: profile.rankAllTotal }}
            />
            <Field label="CET-4" name="cet4" defaultValue={profile.cet4} required />
            <Field label="CET-6" name="cet6" defaultValue={profile.cet6} required />
            <div className="lg:col-start-1">
              <Field label="托福" name="toefl" defaultValue={profile.toefl} />
            </div>
            <Field label="雅思" name="ielts" defaultValue={profile.ielts} />
            <Field label="GRE" name="gre" defaultValue={profile.gre} />
          </div>
        </Section>
      </form>

      <div
        aria-live="polite"
        className={`fixed bottom-4 right-4 z-40 rounded-lg bg-black px-3 py-1.5 text-xs font-medium text-white transition-opacity duration-300 ${
          savedAt && !pending ? "opacity-100" : "opacity-0"
        }`}
      >
        已自动保存 {savedAt}
      </div>
    </>
  );
}

function Section({
  id,
  title,
  icon: Icon,
  children,
}: {
  id: string;
  title: string;
  icon: (p: { className?: string }) => React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section id={id} className="scroll-mt-24">
      <h2 className="mb-3 flex items-center gap-2 px-1 text-[15px] font-semibold text-content-emphasis">
        <Icon className="size-4 text-neutral-600" />
        {title}
      </h2>
      <div className="rounded-xl border border-border-subtle bg-white">{children}</div>
    </section>
  );
}
