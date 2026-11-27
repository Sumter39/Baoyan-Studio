import { connection } from "next/server";
import { prisma } from "@/lib/prisma";
import { AI_TOOL_CATALOG } from "@/lib/ai/tool-meta";
import { resolveToolNames } from "@/lib/ai/tools";
import { WRITER_SCENES } from "@/lib/writer";
import { ToolsDirectory, type ToolDirectoryItem } from "@/features/ai/tools-directory";
import { AI_TOOLS_VIEW_KEY, parseToolView } from "@/features/ai/tools-view-prefs";

export const instant = false;

const EXTRA_SCENE_LABELS: Record<string, string> = {
  "advisor-analyze": "导师来信分析",
  "course-chat": "课程助教",
  "course-review": "课件生成",
  "vision-transcribe": "视觉转写",
};

export default async function AiToolsPage() {
  await connection();

  const [viewSetting, writerMounts] = await Promise.all([
    prisma.appSetting.findUnique({ where: { key: AI_TOOLS_VIEW_KEY } }),
    Promise.all(
      WRITER_SCENES.map(async (scene) => ({
        key: `writer-${scene.key}`,
        label: scene.label,
        names: await resolveToolNames(`writer-${scene.key}`),
      })),
    ),
  ]);
  const sceneLabels = new Map([
    ...WRITER_SCENES.map((scene) => [`writer-${scene.key}`, scene.label] as const),
    ...Object.entries(EXTRA_SCENE_LABELS),
  ]);
  const tools: ToolDirectoryItem[] = Object.entries(AI_TOOL_CATALOG).map(([id, meta]) => {
    const configurable = meta.group === "AI 文书" && meta.kind === "工具";
    const mountScenes = configurable
      ? writerMounts
          .filter((scene) => scene.names.includes(id))
          .map((scene) => ({ key: scene.key, label: scene.label }))
      : meta.mountSceneKeys.map((key) => ({ key, label: sceneLabels.get(key) ?? key }));
    return {
      id,
      label: meta.label,
      desc: meta.desc,
      group: meta.group,
      access: meta.access,
      kind: meta.kind,
      input: meta.input,
      description: meta.description ?? meta.desc,
      mountScenes,
      ...(id === "read_attachment" ? { mountNote: "有文档附件时挂载" } : {}),
    };
  });

  return <ToolsDirectory tools={tools} initialView={parseToolView(viewSetting?.value)} />;
}
