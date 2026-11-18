"use client";

import { useEffect, useRef, useState, useTransition } from "react";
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
import { BirthDateInput, Field, Pair, RegionPicker, SelectField } from "@/features/profile/profile-form-fields";
import { FamilyEditor, StudyWorkEditor } from "@/features/profile/profile-form-tables";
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
