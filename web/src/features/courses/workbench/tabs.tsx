"use client";

import { CircleAlert, NotebookPen, Star } from "lucide-react";

export type WorkbenchChapter = { id: number; title: string; content: string };
export type WorkbenchFile = {
  id: number;
  name: string;
  ext: string;
  kind: string;
  size: number;
  /** 课件在当前正文里有来源映射（已生成过） */
  hasMapping: boolean;
  /** 上传时间（ISO，管理页时间列） */
  uploadedAt: string;
  /** 最近一次成功生成的时间（ISO）；null = 从未生成或历史数据无记录 */
  generatedAt: string | null;
};

export type QuizSub = "practice" | "wrong" | "fav";

/** 课件上传接受的文件类型 = 解析能力清单（左栏「上传课件」、管理页共用） */
export const COURSEWARE_ACCEPT = ".pdf,.pptx,.pptm,.ppsx,.ppsm,.potx,.potm,.docx,.docm,.md,.markdown,.mdx";

export type CourseTab =
  | { id: string; kind: "doc"; title: string }
  | { id: string; kind: "file"; refId: number; title: string; ext: string }
  | { id: string; kind: "manage"; title: string }
  | { id: string; kind: "quiz"; refId: QuizSub; title: string };

export const QUIZ_ROWS: { sub: QuizSub; label: string; icon: typeof NotebookPen }[] = [
  { sub: "practice", label: "练习", icon: NotebookPen },
  { sub: "wrong", label: "错题", icon: CircleAlert },
  { sub: "fav", label: "收藏", icon: Star },
];

export const QUIZ_TAB_TITLE: Record<QuizSub, string> = { practice: "练习", wrong: "错题", fav: "收藏" };

export const tabId = {
  doc: "doc",
  file: (id: number) => `file-${id}`,
  manage: "manage",
  quiz: (sub: QuizSub) => `quiz-${sub}`,
};
