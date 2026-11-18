"use client";

import type { ReactNode } from "react";
import { Dropdown, LockedSlot, type DropdownOption } from "@/components/ui/dropdown";
import { RECOMMEND_LEVELS, RECOMMEND_ROLES, RECOMMEND_TITLES, type StatementSceneKey } from "@/lib/statement";
import type { GateItemId } from "@/features/writer/statement-gate-card";
import type { TargetMajorRow } from "@/features/writer/editor";
import { cn } from "@/lib/utils";

/** 配置卡里的单字段：小标签 + 控件 */
export function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1 block pl-[5px] text-[11px] text-neutral-400">{label}</span>
      {children}
    </label>
  );
}

/** 门禁定位的发光覆盖层：盖在控件上方（pointer-events-none，不碰真实控件），box-shadow 实线光圈 /
 *  outline 虚线描边两种形态（keyframes 在 globals.css）。key = 点击 nonce——同一目标连点时覆盖层重挂、
 *  动画必重启；同时是 scrollIntoView 的 data-gate 锚点 */
function GlowBox({
  id,
  flash,
  dashed = false,
  children,
}: {
  id: GateItemId;
  /** 编辑器门禁定位态：id 匹配的框发光 */
  flash: { id: GateItemId; nonce: number } | null;
  dashed?: boolean;
  children: ReactNode;
}) {
  const active = flash?.id === id;
  return (
    <div data-gate={id} className="relative rounded-md">
      {children}
      {active && flash ? (
        <div
          key={flash.nonce}
          aria-hidden
          className={cn("pointer-events-none absolute inset-0 rounded-md", dashed && "outline-[1.5px] outline-dashed outline-transparent")}
          style={{ animation: `${dashed ? "gate-glow-dashed" : "gate-glow"} 1.6s ease-out forwards` }}
        />
      ) : null}
    </div>
  );
}

/** 右栏参数卡：随场景变化的 选择行（套磁/回复共用三级联动的学校→学院→导师；
 *  个人陈述、面试介绍与推荐信共用数据源 TargetMajor 的学校→学院→专业级联，选定专业固定所属院校；
 *  推荐信级联下另有推荐人一行：身份/职称/姓名/层次默认空、逐框属于对话门禁条目，选项可在下拉搜索框自定义）。
 *  flash = 门禁引导卡定位态：对应输入框经 GlowBox 同时发光一拍（连点可重启） */
export function StatementParams({
  sceneKey,
  flash = null,
  curSchool,
  curCollege,
  schoolOptions,
  collegeOptions,
  advisorOptions,
  advisorId,
  pickSchool,
  pickCollege,
  pickAdvisor,
  targetMajors,
  curMajorSchool,
  curMajorCollege,
  majorSchoolOptions,
  majorCollegeOptions,
  majorOptions,
  majorId,
  pickMajorSchool,
  pickMajorCollege,
  pickMajor,
  role,
  setRole,
  recommenderTitle,
  setRecommenderTitle,
  recommender,
  setRecommender,
  level,
  setLevel,
}: {
  sceneKey: StatementSceneKey;
  /** 门禁引导卡定位态：id 匹配的框发光（nonce 驱动连点重启） */
  flash?: { id: GateItemId; nonce: number } | null;
  curSchool: string;
  curCollege: string;
  schoolOptions: DropdownOption[];
  collegeOptions: DropdownOption[];
  advisorOptions: DropdownOption[];
  advisorId: number | null;
  pickSchool: (v: string) => void;
  pickCollege: (v: string) => void;
  pickAdvisor: (v: string) => void;
  /** 个人陈述/面试介绍/推荐信的学校→学院→专业级联（数据源 TargetMajor） */
  targetMajors: TargetMajorRow[];
  curMajorSchool: string;
  curMajorCollege: string;
  majorSchoolOptions: DropdownOption[];
  majorCollegeOptions: DropdownOption[];
  majorOptions: DropdownOption[];
  majorId: number | null;
  pickMajorSchool: (v: string) => void;
  pickMajorCollege: (v: string) => void;
  pickMajor: (v: string) => void;
  role: string;
  setRole: (v: string) => void;
  /** 推荐信推荐人四项：默认全空、逐框属于对话门禁；身份/职称/层次下拉可搜索并可采纳自定义输入，姓名手填 */
  recommenderTitle: string;
  setRecommenderTitle: (v: string) => void;
  recommender: string;
  setRecommender: (v: string) => void;
  level: string;
  setLevel: (v: string) => void;
}) {
  // 学校 → 学院 → 导师三级联动（套磁信与回复邮件两场景同构，复用一份）
  const advisorCascade = (
    <>
      <Field label="学校">
        <GlowBox id="advisor" flash={flash}>
          <Dropdown value={curSchool} onChange={pickSchool} options={schoolOptions} placeholder="选择学校" />
        </GlowBox>
      </Field>
      <Field label="学院">
        {curSchool ? (
          <GlowBox id="advisor" flash={flash}>
            <Dropdown value={curCollege} onChange={pickCollege} options={collegeOptions} placeholder="选择学院" />
          </GlowBox>
        ) : (
          <GlowBox id="advisor" flash={flash} dashed>
            <LockedSlot />
          </GlowBox>
        )}
      </Field>
      <Field label="导师">
        {curCollege ? (
          <GlowBox id="advisor" flash={flash}>
            <Dropdown
              value={advisorId === null ? "" : String(advisorId)}
              onChange={pickAdvisor}
              options={advisorOptions}
              searchable
              placeholder="搜索导师姓名"
            />
          </GlowBox>
        ) : (
          <GlowBox id="advisor" flash={flash} dashed>
            <LockedSlot />
          </GlowBox>
        )}
      </Field>
    </>
  );

  // 学校 → 学院 → 专业三级联动（个人陈述与面试介绍同构，复用一份）
  const majorCascade = (
    <>
      <Field label="学校">
        <GlowBox id="major" flash={flash}>
          <Dropdown value={curMajorSchool} onChange={pickMajorSchool} options={majorSchoolOptions} placeholder="选择学校" />
        </GlowBox>
      </Field>
      <Field label="学院">
        {curMajorSchool ? (
          <GlowBox id="major" flash={flash}>
            <Dropdown value={curMajorCollege} onChange={pickMajorCollege} options={majorCollegeOptions} placeholder="选择学院" />
          </GlowBox>
        ) : (
          <GlowBox id="major" flash={flash} dashed>
            <LockedSlot />
          </GlowBox>
        )}
      </Field>
      <Field label="专业">
        {curMajorCollege ? (
          <GlowBox id="major" flash={flash}>
            <Dropdown
              value={majorId === null ? "" : String(majorId)}
              onChange={pickMajor}
              options={majorOptions}
              searchable
              placeholder="选择专业"
            />
          </GlowBox>
        ) : (
          <GlowBox id="major" flash={flash} dashed>
            <LockedSlot />
          </GlowBox>
        )}
      </Field>
    </>
  );

  return (
    <div className="mx-auto w-full max-w-[880px] shrink-0 py-3">
      {sceneKey === "taocixin" || sceneKey === "reply" ? (
        // 学院名普遍比学校/导师长：学院列放宽、导师列收窄
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.8fr)] gap-2.5">{advisorCascade}</div>
      ) : null}
      {sceneKey === "ps" || sceneKey === "interview" ? (
        // 学校 → 学院 → 专业（选项随上级过滤，上级未选时下级死框）。
        // 宽度按内容分配：专业列拼着「专业名 · 学位 · 方向」最长，学校名普遍最短；
        // 其余设置不占参数行：个人陈述的侧重在对话里自行说明，面试的时长/语言在右栏讲稿设置卡
        <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-2.5">{majorCascade}</div>
      ) : null}
      {sceneKey === "recommend" ? (
        <div className="flex flex-col gap-2.5">
          <div className="grid grid-cols-[minmax(0,0.8fr)_minmax(0,1fr)_minmax(0,1.6fr)] gap-2.5">
            {majorCascade}
          </div>
          <div className="grid grid-cols-4 gap-2.5">
            <Field label="推荐人身份">
              <GlowBox id="recommender" flash={flash}>
                <Dropdown
                  value={role}
                  onChange={setRole}
                  options={RECOMMEND_ROLES}
                  searchable
                  allowCustom
                  placeholder="选择身份"
                />
              </GlowBox>
            </Field>
            <Field label="职称">
              <GlowBox id="recommender" flash={flash}>
                <Dropdown
                  value={recommenderTitle}
                  onChange={setRecommenderTitle}
                  options={RECOMMEND_TITLES}
                  searchable
                  allowCustom
                  placeholder="选择职称"
                />
              </GlowBox>
            </Field>
            <Field label="姓名">
              <GlowBox id="recommender" flash={flash}>
                <input
                  value={recommender}
                  onChange={(e) => setRecommender(e.target.value)}
                  className="h-9 w-full rounded-md border border-border-subtle bg-white px-2 text-[13px] text-content-default outline-none transition-colors focus:border-neutral-400"
                />
              </GlowBox>
            </Field>
            <Field label="申请层次">
              <GlowBox id="recommender-level" flash={flash}>
                <Dropdown
                  value={level}
                  onChange={setLevel}
                  options={RECOMMEND_LEVELS}
                  searchable
                  allowCustom
                  placeholder="选择层次"
                />
              </GlowBox>
            </Field>
          </div>
        </div>
      ) : null}
    </div>
  );
}
