"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import pcaJson from "china-division/dist/pca-code.json";
import hmtJson from "china-division/dist/HK-MO-TW.json";
import { saveProfile } from "@/app/actions";
import { cn } from "@/lib/utils";
import { ChevronDown, Archive, Gauge, GraduationCap, Users } from "lucide-react";
import { IconResume, IconUser } from "@/components/icons";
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

type FamilyRow = { name: string; relation: string; phone: string; address: string };

function parseFamily(raw: string): FamilyRow[] {
  try {
    const v = JSON.parse(raw || "[]");
    if (!Array.isArray(v)) return [];
    return v.map((r) => ({
      name: String(r?.name ?? ""),
      relation: String(r?.relation ?? ""),
      phone: String(r?.phone ?? ""),
      address: String(r?.address ?? ""),
    }));
  } catch {
    return [];
  }
}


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
  const init = (() => {
    const parts = (defaultValue ?? "").split("/");
    if (parts.length >= 2) {
      return { p: parts[0] ?? "", c: parts[1] ?? "", d: parts[2] ?? "" };
    }
    // 兼容旧值「江西省吉安市」：按区划名前缀匹配
    const v = defaultValue ?? "";
    const prov = PCA.find((n) => v.startsWith(n.name));
    if (!prov) return { p: "", c: "", d: "" };
    const rest = v.slice(prov.name.length);
    const city = prov.children?.find((n) => rest.startsWith(n.name));
    return { p: prov.name, c: city?.name ?? "", d: city ? rest.slice(city.name.length) : "" };
  })();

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

/** 可复制文本的下拉：值是普通文本（可选中复制），点箭头/双击才开列表 */
/** 出生年月：年月复合输入，存储格式 YYYY-MM */
function BirthDateInput({ value, onChange }: { value: string; onChange: () => void }) {
  const [y, setY] = useState(value.split("-")[0] ?? "");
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
  onChange,
}: {
  label: string;
  name: string;
  defaultValue?: string;
  placeholder?: string;
  required?: boolean;
  /** 位数与可选上限；启用后只允许数字且不为 0 开头 */
  numeric?: { len: number; clamp?: number };
  onChange: () => void;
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
        onChange={(e) => {
          if (numeric) sanitizeNum(e, numeric.len, numeric.clamp);
          onChange();
        }}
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
  onChange,
}: {
  label: string;
  left: { name: string; value: string };
  right: { name: string; value: string };
  required?: boolean;
  onChange: () => void;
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
          onChange={onChange}
          className="h-9 min-w-0 flex-1 rounded-md border-border-subtle text-[13px] shadow-none"
        />
        <span className="text-neutral-400">/</span>
        <Input
          name={right.name}
          defaultValue={right.value}
          onChange={onChange}
          className="h-9 min-w-0 flex-1 rounded-md border-border-subtle text-[13px] shadow-none"
        />
      </div>
    </div>
  );
}

/** 表格列定义：key 即数据键，label 兼作表头与 placeholder 回退 */
type Column<T> = {
  key: keyof T & string;
  label: string;
  placeholder?: string;
  headerClass?: string;
  numeric?: boolean;
  sanitize?: (v: string) => string;
  /** 年月复合输入（框/框），存储格式 YYYY-M */
  ym?: boolean;
};

/** 拼接 年-月，空段自动略过 */
const joinYM = (a: string, b: string) => [a, b].filter(Boolean).join("-");

const CELL =
  "h-9 w-full rounded-md border border-transparent bg-transparent px-2 text-[13px] text-content-default outline-none transition-colors placeholder:text-neutral-300 hover:border-border-subtle focus:border-neutral-300 focus:bg-neutral-50";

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
              rows.map((row, i) => (
                <tr key={i} className="border-b border-border-subtle last:border-0">
                  {columns.map((c) => (
                    <td key={c.key} className={c.ym ? "py-1 pl-1 pr-4" : "px-1 py-1"}>
                      {c.ym ? (
                        <YMBoxes
                          fill
                          y={(row[c.key] || "").split("-")[0] ?? ""}
                          m={(row[c.key] || "").split("-")[1] ?? ""}
                          onY={(v) => patch(i, c.key, joinYM(v, (row[c.key] || "").split("-")[1] ?? ""))}
                          onM={(v) => patch(i, c.key, joinYM((row[c.key] || "").split("-")[0] ?? "", v))}
                        />
                      ) : (
                        <input
                          value={row[c.key]}
                          placeholder={c.placeholder ?? c.label}
                          inputMode={c.numeric ? "numeric" : undefined}
                          onChange={(e) => patch(i, c.key, c.sanitize ? c.sanitize(e.target.value) : e.target.value)}
                          className={CELL}
                        />
                      )}
                    </td>
                  ))}
                  <td className="px-1 py-1 text-center">
                    <button
                      type="button"
                      onClick={() => setRows((prev) => prev.filter((_, idx) => idx !== i))}
                      className="rounded-md px-2 py-1 text-xs text-neutral-400 transition-colors hover:bg-neutral-100 hover:text-rose-500"
                    >
                      删除
                    </button>
                  </td>
                </tr>
              ))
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
  { key: "relation", label: "关系", placeholder: "父亲 / 母亲", headerClass: "w-32" },
  { key: "phone", label: "电话", headerClass: "w-40", numeric: true },
  { key: "address", label: "地址", placeholder: "住址" },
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

type StudyWorkRow = { start: string; end: string; org: string; role: string };

function parseStudyWork(raw: string): StudyWorkRow[] {
  try {
    const v = JSON.parse(raw || "[]");
    if (!Array.isArray(v)) return [];
    return v.map((r) => ({
      start: String(r?.start ?? ""),
      end: String(r?.end ?? ""),
      org: String(r?.org ?? ""),
      role: String(r?.role ?? ""),
    }));
  } catch {
    return [];
  }
}

const STUDY_WORK_COLUMNS: Column<StudyWorkRow>[] = [
  { key: "start", label: "起始时间", headerClass: "w-44", ym: true },
  { key: "end", label: "结束时间", headerClass: "w-44", ym: true },
  { key: "org", label: "学校或工作单位", placeholder: "同济大学" },
  { key: "role", label: "担任职务", placeholder: "学生", headerClass: "w-32" },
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
    update();
    // 带 hash 进入（如 /profile#honors）时浏览器先跳到位，NavPanel 可能还没监听——补两拍确保首帧高亮
    requestAnimationFrame(update);
    const t = setTimeout(update, 250);
    container.addEventListener("scroll", update, { passive: true });
    // 位置记忆：无 hash 进入时滚回上次所在分区（瞬时定位，不走平滑动画）
    if (!window.location.hash) {
      const last = localStorage.getItem("profile-anchor");
      const el = last ? document.getElementById(last) : null;
      if (el) {
        const margin = parseFloat(getComputedStyle(el).scrollMarginTop || "0") || 0;
        const root = container as HTMLElement;
        root.scrollTop += el.getBoundingClientRect().top - root.getBoundingClientRect().top - margin;
      }
    }
    return () => {
      clearTimeout(t);
      container.removeEventListener("scroll", update);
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
            <Field label="姓名" name="name" defaultValue={profile.name} required onChange={scheduleSave} />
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
            <Field label="手机号" name="phone" defaultValue={profile.phone} required onChange={scheduleSave} />
            <Field label="邮箱" name="email" defaultValue={profile.email} required onChange={scheduleSave} />
            <div className="sm:col-span-2">
              <Field
                label="通讯地址"
                name="mailingAddress"
                defaultValue={profile.mailingAddress}
                placeholder="省 / 市 / 区 + 街道门牌号，用于寄送录取通知书"
                required
                onChange={scheduleSave}
              />
            </div>
            <Field
              label="通讯地址邮政编码"
              name="mailingAddressZip"
              defaultValue={profile.mailingAddressZip}
              required
              numeric={{ len: 6 }}
              onChange={scheduleSave}
            />
          </div>
        </Section>

        <Section id="education" title="教育背景" icon={GraduationCap}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <Field label="学校" name="school" defaultValue={profile.school} required onChange={scheduleSave} />
            <Field label="学院" name="college" defaultValue={profile.college} onChange={scheduleSave} />
            <Field label="专业" name="major" defaultValue={profile.major} required onChange={scheduleSave} />
            <Field label="学历层次" name="degree" defaultValue={profile.degree} required onChange={scheduleSave} />
            <Field label="入学年份" name="enrollYear" defaultValue={profile.enrollYear} required numeric={{ len: 4 }} onChange={scheduleSave} />
            <Field
              label="预计毕业"
              name="graduationYear"
              defaultValue={profile.graduationYear}
              required
              numeric={{ len: 4 }}
              onChange={scheduleSave}
            />
          </div>
        </Section>

        <Section id="studyWork" title="学习和工作经历" icon={IconResume}>
          <StudyWorkEditor defaultValue={parseStudyWork(profile.studyWork)} onChange={scheduleSave} />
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
              onChange={scheduleSave}
            />
            <Field
              label="单位邮政编码"
              name="archiveUnitZip"
              defaultValue={profile.archiveUnitZip}
              numeric={{ len: 6 }}
              onChange={scheduleSave}
            />
            <div className="space-y-1.5 sm:col-span-2 lg:col-span-3">
              <Label className="text-xs font-medium text-neutral-600">
                <span>档案所在单位地址</span>
              </Label>
              <Input
                name="archiveUnitAddress"
                defaultValue={profile.archiveUnitAddress}
                placeholder="省 / 市 / 区 + 详细门牌与科室"
                onChange={scheduleSave}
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
                onChange={scheduleSave}
                className="h-9 rounded-md border-border-subtle text-[13px] shadow-none"
              />
            </div>
          </div>
        </Section>

        <Section id="family" title="家庭主要成员" icon={Users}>
          <FamilyEditor defaultValue={parseFamily(profile.family)} onChange={scheduleSave} />
        </Section>

        <Section id="scores" title="学习成绩" icon={Gauge}>
          <div className="grid gap-x-4 gap-y-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-3">
            <Pair
              label="GPA"
              required
              left={{ name: "gpa", value: profile.gpa }}
              right={{ name: "gpaScale", value: profile.gpaScale }}
              onChange={scheduleSave}
            />
            <Pair
              label="绩点排名"
              required
              left={{ name: "rank", value: profile.rank }}
              right={{ name: "rankTotal", value: profile.rankTotal }}
              onChange={scheduleSave}
            />
            <Pair
              label="综合排名"
              left={{ name: "rankAll", value: profile.rankAll }}
              right={{ name: "rankAllTotal", value: profile.rankAllTotal }}
              onChange={scheduleSave}
            />
            <Field label="CET-4" name="cet4" defaultValue={profile.cet4} required onChange={scheduleSave} />
            <Field label="CET-6" name="cet6" defaultValue={profile.cet6} required onChange={scheduleSave} />
            <div className="lg:col-start-1">
              <Field label="托福" name="toefl" defaultValue={profile.toefl} onChange={scheduleSave} />
            </div>
            <Field label="雅思" name="ielts" defaultValue={profile.ielts} onChange={scheduleSave} />
            <Field label="GRE" name="gre" defaultValue={profile.gre} onChange={scheduleSave} />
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
