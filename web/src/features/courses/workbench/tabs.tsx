"use client";

import { CircleAlert, NotebookPen, Star } from "lucide-react";

export type WorkbenchChapter = { id: number; title: string; content: string };
export type WorkbenchFile = { id: number; name: string; ext: string; kind: string; size: number };

export type QuizSub = "practice" | "wrong" | "fav";

export type CourseTab =
  | { id: string; kind: "chapter"; refId: number; title: string }
  | { id: string; kind: "file"; refId: number; title: string; ext: string }
  | { id: string; kind: "quiz"; refId: QuizSub; title: string };

export const QUIZ_ROWS: { sub: QuizSub; label: string; icon: typeof NotebookPen }[] = [
  { sub: "practice", label: "练习", icon: NotebookPen },
  { sub: "wrong", label: "错题", icon: CircleAlert },
  { sub: "fav", label: "收藏", icon: Star },
];

export const QUIZ_TAB_TITLE: Record<QuizSub, string> = { practice: "练习", wrong: "错题", fav: "收藏" };

export const tabId = {
  chapter: (id: number) => `chapter-${id}`,
  file: (id: number) => `file-${id}`,
  quiz: (sub: QuizSub) => `quiz-${sub}`,
};
