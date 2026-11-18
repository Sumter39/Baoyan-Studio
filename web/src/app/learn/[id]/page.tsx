import { notFound } from "next/navigation";
import { type SceneKey, Workbench } from "./workbench";
import { courseById, demoCourses } from "../demo-data";
import type { QuizMode } from "./scenes/quiz";

export const instant = false;

const SCENES: SceneKey[] = ["home", "card", "review", "quiz", "qa"];

export function generateStaticParams() {
  return demoCourses.map((c) => ({ id: c.id }));
}

export default async function LearnCoursePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ scene?: string; point?: string; mode?: string }>;
}) {
  const { id } = await params;
  const { scene, point, mode } = await searchParams;
  const course = courseById(id);
  if (!course) notFound();
  const initialScene = SCENES.includes(scene as SceneKey) ? (scene as SceneKey) : undefined;
  const initialQuizMode: QuizMode | undefined = mode === "wrong" ? "wrong" : undefined;
  return <Workbench course={course} initialScene={initialScene} initialPoint={point} initialQuizMode={initialQuizMode} />;
}
