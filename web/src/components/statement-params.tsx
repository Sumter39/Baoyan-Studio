"use client";

import type { ReactNode } from "react";
import { Dropdown, LockedSlot, type DropdownOption } from "@/components/ui/dropdown";
import {
  INTERVIEW_DURATIONS,
  INTERVIEW_LANGS,
  PS_FOCUS,
  RECOMMEND_FOCUS,
  RECOMMEND_ROLES,
  REPLY_INTENTS,
  type StatementSceneKey,
} from "@/lib/statement";
import { cn } from "@/lib/utils";

const textareaCls =
  "w-full rounded-lg border border-border-subtle bg-white px-2.5 py-1.5 text-[12px] leading-relaxed text-content-default outline-none transition-colors placeholder:text-neutral-300 focus:border-neutral-400";

/** 配置卡里的单字段：小标签 + 控件 */
export function Field({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <label className={cn("block min-w-0", className)}>
      <span className="mb-1 block pl-[5px] text-[11px] text-neutral-400">{label}</span>
      {children}
    </label>
  );
}

/** 中区参数卡：随场景变化的 选择行（套磁/回复共用三级联动的学校→学院→导师） */
export function StatementParams({
  sceneKey,
  curSchool,
  curCollege,
  schoolOptions,
  collegeOptions,
  advisorOptions,
  advisorId,
  pickSchool,
  pickCollege,
  pickAdvisor,
  targetId,
  setTargetId,
  targetOptions,
  intent,
  setIntent,
  focus,
  setFocus,
  duration,
  setDuration,
  language,
  setLanguage,
  role,
  setRole,
  interviewWords,
  replyNote,
  setReplyNote,
}: {
  sceneKey: StatementSceneKey;
  curSchool: string;
  curCollege: string;
  schoolOptions: DropdownOption[];
  collegeOptions: DropdownOption[];
  advisorOptions: DropdownOption[];
  advisorId: number | null;
  pickSchool: (v: string) => void;
  pickCollege: (v: string) => void;
  pickAdvisor: (v: string) => void;
  targetId: number | null;
  setTargetId: (id: number) => void;
  targetOptions: DropdownOption[];
  intent: string;
  setIntent: (v: string) => void;
  focus: string;
  setFocus: (v: string) => void;
  duration: string;
  setDuration: (v: string) => void;
  language: string;
  setLanguage: (v: string) => void;
  role: string;
  setRole: (v: string) => void;
  interviewWords: number;
  replyNote: string;
  setReplyNote: (v: string) => void;
}) {
  // 学校 → 学院 → 导师三级联动（套磁信与回复邮件两场景同构，复用一份）
  const advisorCascade = (
    <>
      <Field label="学校">
        <Dropdown value={curSchool} onChange={pickSchool} options={schoolOptions} placeholder="选择学校" />
      </Field>
      <Field label="学院">
        {curSchool ? (
          <Dropdown value={curCollege} onChange={pickCollege} options={collegeOptions} placeholder="选择学院" />
        ) : (
          <LockedSlot />
        )}
      </Field>
      <Field label="导师">
        {curCollege ? (
          <Dropdown
            value={advisorId === null ? "" : String(advisorId)}
            onChange={pickAdvisor}
            options={advisorOptions}
            searchable
            placeholder="搜索导师姓名"
          />
        ) : (
          <LockedSlot />
        )}
      </Field>
    </>
  );

  return (
    <div className="mx-auto w-full max-w-[880px] shrink-0 py-3">
      {sceneKey === "taocixin" ? (
        // 学院名普遍比学校/导师长：学院列放宽、导师列收窄
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.8fr)] gap-2.5">{advisorCascade}</div>
      ) : null}
      {sceneKey === "reply" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_minmax(0,0.8fr)_minmax(0,1fr)] gap-2.5">
          {advisorCascade}
          <Field label="回复意图">
            <Dropdown value={intent} onChange={setIntent} options={REPLY_INTENTS} placeholder="回复意图" />
          </Field>
        </div>
      ) : null}
      {sceneKey === "ps" ? (
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="目标院校">
            <Dropdown
              value={targetId === null ? "" : String(targetId)}
              onChange={(v) => setTargetId(Number(v))}
              options={targetOptions}
              placeholder="选择目标院校"
            />
          </Field>
          <Field label="侧重点">
            <Dropdown value={focus} onChange={setFocus} options={PS_FOCUS} placeholder="侧重点" />
          </Field>
        </div>
      ) : null}
      {sceneKey === "interview" ? (
        <>
          <div className="grid grid-cols-[minmax(0,1fr)_150px_150px] gap-2.5">
            <Field label="目标院校">
              <Dropdown
                value={targetId === null ? "" : String(targetId)}
                onChange={(v) => setTargetId(Number(v))}
                options={targetOptions}
                placeholder="选择目标院校"
              />
            </Field>
            <Field label="时长">
              <Dropdown value={duration} onChange={setDuration} options={[...INTERVIEW_DURATIONS]} placeholder="时长" />
            </Field>
            <Field label="语言">
              <Dropdown value={language} onChange={setLanguage} options={[...INTERVIEW_LANGS]} placeholder="语言" />
            </Field>
          </div>
          <p className="mt-2 text-[10.5px] text-neutral-400">篇幅 ≈ {interviewWords} 字 · 随时长与语言自动（中文 220 字/分，英文 140 词/分）</p>
        </>
      ) : null}
      {sceneKey === "recommend" ? (
        <div className="grid grid-cols-[minmax(0,1fr)_150px_150px] gap-2.5">
          <Field label="目标院校">
            <Dropdown
              value={targetId === null ? "" : String(targetId)}
              onChange={(v) => setTargetId(Number(v))}
              options={targetOptions}
              placeholder="选择目标院校"
            />
          </Field>
          <Field label="推荐人身份">
            <Dropdown value={role} onChange={setRole} options={RECOMMEND_ROLES} placeholder="推荐人身份" />
          </Field>
          <Field label="评价侧重">
            <Dropdown value={focus} onChange={setFocus} options={[...RECOMMEND_FOCUS]} placeholder="评价侧重" />
          </Field>
        </div>
      ) : null}

      {/* 场景专属第二行：回复要点 */}
      {sceneKey === "reply" ? (
        <Field label="回复要点" className="mt-2.5">
          <textarea
            value={replyNote}
            onChange={(e) => setReplyNote(e.target.value)}
            rows={2}
            className={cn(textareaCls, "resize-none")}
          />
        </Field>
      ) : null}
    </div>
  );
}
