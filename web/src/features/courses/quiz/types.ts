/** 题集前后端共用的题型 / 状态 / JSON 形状（本文件不得 import 服务端模块） */

export type QuestionType = "single" | "multiple" | "judge" | "fill";

export const QUESTION_TYPES: QuestionType[] = ["single", "multiple", "judge", "fill"];

export type QuestionOption = { key: string; text: string };

/** single/multiple: string[]（选项 key）；judge: boolean；fill: string[]（可接受答案） */
export type AnswerValue = string[] | boolean;

export type QuestionStatus = "active" | "stale" | "archived" | "disputed";

export type WrongStatus = "active" | "mastered" | "ignored";

export type PracticeMode = "random" | "chapter" | "wrong" | "fav" | "single";

export const PRACTICE_LIMIT = 10;

/** 列表行：不带答案与解析，只带做题需要的展示与状态 */
export type QuizRow = {
  id: number;
  chapterId: number | null;
  chapterTitle: string;
  type: QuestionType;
  stem: string;
  difficulty: number;
  tags: string[];
  status: QuestionStatus;
  /// ai | import | manual：题库来源切换（AI 题库 / 个人题库）按它过滤
  source: "ai" | "import" | "manual";
  /** 编辑过（attempts 历史里带 edited 标记时由前端展示） */
  starred: boolean;
  wrong: { wrongCount: number; status: WrongStatus; streak: number } | null;
};

/** 答题页的题目：服务端剥掉答案与解析 */
export type QuizSessionQuestion = {
  id: number;
  chapterId: number | null;
  chapterTitle: string;
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
};

/** 提交后返回的判分结果 */
export type QuizGrade = {
  questionId: number;
  correct: boolean;
  correctAnswer: AnswerValue;
  explanation: string;
  sourceChapterTitle: string;
  sourceQuote: string;
};

export type QuizSessionDetail = {
  id: number;
  mode: PracticeMode;
  total: number;
  correct: number;
  finished: boolean;
  createdAt: string;
  questions: QuizSessionQuestion[];
  grades: QuizGrade[];
  currentQuestionId: number | null;
};

export type QuizSummary = {
  total: number;
  mastered: number;
  wrongActive: number;
  favCount: number;
  chapters: { id: number; title: string; total: number; mastered: number }[];
  unfinished:
    | { id: number; mode: PracticeMode; answered: number; total: number; questionIds: number[] }
    | null;
  lastFinished: { id: number; total: number; correct: number; createdAt: string } | null;
};

export type QuizWrongEntry = {
  question: QuizRow;
  wrongCount: number;
  status: WrongStatus;
  lastWrongAt: string | null;
};

export type QuizFavoriteEntry = {
  question: QuizRow;
  createdAt: string;
};

export type QuizDraftQuestion = {
  type: QuestionType;
  stem: string;
  options: QuestionOption[];
  answer: AnswerValue;
  explanation: string;
  difficulty: number;
  tags: string[];
  sourceQuote: string;
  /** 导入时 AI 归的章：已有章题名或空（未分章） */
  chapterTitle: string;
};

export type QuizImportDraft = {
  files: string[];
  chapters: { title: string; questionCount: number; chapterId: number | null }[];
  questions: QuizDraftQuestion[];
};

export type AnswerCheck = (answer: AnswerValue, correct: AnswerValue) => boolean;

/** 单选/多选：选项 key 集合；判断：布尔；填空：规范化字符串命中任一答案 */
export const normalizeFill = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .replace(/[\s，。；、,.;:：!！?？"'“”‘’()（）]/g, "");

export function checkAnswer(type: QuestionType, answer: AnswerValue, correct: AnswerValue): boolean {
  if (type === "judge") return typeof answer === "boolean" && answer === correct;
  if (type === "fill") {
    if (!Array.isArray(answer) || !Array.isArray(correct)) return false;
    const got = normalizeFill(answer.join(""));
    return correct.some((item) => typeof item === "string" && normalizeFill(item) === got);
  }
  if (!Array.isArray(answer) || !Array.isArray(correct)) return false;
  const got = new Set(answer);
  const want = new Set(correct);
  if (type === "single") return got.size === 1 && want.size === 1 && [...got][0] === [...want][0];
  return got.size === want.size && [...got].every((k) => want.has(k));
}