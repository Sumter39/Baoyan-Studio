export type ToolViewMode = "grid" | "list";

export const AI_TOOLS_VIEW_KEY = "ai-tools-view";
export const AI_TOOLS_VIEW_DEFAULT: ToolViewMode = "list";

export function parseToolView(value: string | null | undefined): ToolViewMode {
  return value === "grid" ? "grid" : AI_TOOLS_VIEW_DEFAULT;
}
