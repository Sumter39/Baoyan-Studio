"use client";

import { useState } from "react";
import pcaJson from "china-division/dist/pca-code.json";
import hmtJson from "china-division/dist/HK-MO-TW.json";
import { Dropdown } from "@/components/ui/dropdown";
import { YMBoxes } from "@/components/award-exp-rows";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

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


export function RegionPicker({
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
export function BirthDateInput({ value, onChange }: { value: string; onChange: () => void }) {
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

export function SelectField({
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

export function Field({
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

export function Pair({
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