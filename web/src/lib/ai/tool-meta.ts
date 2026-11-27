export type AiToolGroup = "AI 文书" | "导师" | "课程学习" | "通用";
export type AiToolAccess = "只读" | "写入" | "流程";
export type AiToolKind = "工具" | "正文通道" | "管线阶段" | "AI 能力";

export type ToolMetadata = {
  id: string;
  label: string;
  execLabel: string;
  desc: string;
  group: AiToolGroup;
  access: AiToolAccess;
  kind: AiToolKind;
  input: string;
  description?: string;
  mountSceneKeys: readonly string[];
};

const WRITER_TOOL_SCENES = ["writer-taocixin", "writer-reply", "writer-ps", "writer-interview", "writer-recommend"] as const;

export const TOOL_METADATA = [
  { id: "get_profile", label: "读取档案", execLabel: "档案全档", desc: "读取档案字段", group: "AI 文书", access: "只读", kind: "工具", input: "无参数", mountSceneKeys: WRITER_TOOL_SCENES },
  { id: "search_experiences", label: "检索经历", execLabel: "经历素材", desc: "按关键词检索经历", group: "AI 文书", access: "只读", kind: "工具", input: "关键词", mountSceneKeys: WRITER_TOOL_SCENES },
  { id: "search_awards", label: "检索荣誉", execLabel: "荣誉奖项", desc: "按关键词检索荣誉", group: "AI 文书", access: "只读", kind: "工具", input: "关键词", mountSceneKeys: WRITER_TOOL_SCENES },
  { id: "search_materials", label: "检索材料", execLabel: "材料库", desc: "检索材料文件清单", group: "AI 文书", access: "只读", kind: "工具", input: "关键词", mountSceneKeys: WRITER_TOOL_SCENES },
  { id: "search_mails", label: "检索往来信", execLabel: "往来信", desc: "检索导师往来信", group: "AI 文书", access: "只读", kind: "工具", input: "关键词", mountSceneKeys: WRITER_TOOL_SCENES },
  {
    id: "read_attachment",
    label: "读取附件",
    execLabel: "读取附件",
    desc: "读取会话附件正文",
    group: "通用",
    access: "只读",
    kind: "工具",
    input: "附件名 1–8 个",
    description: "按名称读取本会话附件正文；图片不经过此工具。",
    mountSceneKeys: [...WRITER_TOOL_SCENES, "course-chat"],
  },
  {
    id: "write_doc",
    label: "写入邮件",
    execLabel: "写入邮件",
    desc: "全量写入邮件正文",
    group: "AI 文书",
    access: "写入",
    kind: "正文通道",
    input: "完整 HTML",
    description: "把生成结果全量写入当前邮件正文。",
    mountSceneKeys: WRITER_TOOL_SCENES,
  },
  {
    id: "ask_user",
    label: "意图澄清",
    execLabel: "意图澄清",
    desc: "提问并等待回答",
    group: "通用",
    access: "流程",
    kind: "工具",
    input: "问题与选项",
    description: "缺少必要信息时向用户提问，回答后继续当前任务。",
    mountSceneKeys: [...WRITER_TOOL_SCENES, "course-chat"],
  },
  {
    id: "submit",
    label: "导师信息提取",
    execLabel: "导师信息提取",
    desc: "提取导师信息与意向",
    group: "导师",
    access: "写入",
    kind: "工具",
    input: "结构化字段",
    description: "从来信提取职称、研究方向、招生情况与老师意向。",
    mountSceneKeys: ["advisor-analyze"],
  },
  {
    id: "write_chapter",
    label: "写入章节",
    execLabel: "写入章节",
    desc: "全量写入章节正文",
    group: "课程学习",
    access: "写入",
    kind: "正文通道",
    input: "完整 Markdown",
    description: "把生成结果全量写入当前章节并记录版本。",
    mountSceneKeys: ["course-chat"],
  },
  {
    id: "generate_quiz_questions",
    label: "生成习题",
    execLabel: "生成习题",
    desc: "生成习题并加入题库",
    group: "课程学习",
    access: "写入",
    kind: "工具",
    input: "题量、题型、难度",
    description: "按章节生成单选、多选、判断或填空题并加入课程题库。",
    mountSceneKeys: ["course-chat"],
  },
  {
    id: "parse_courseware",
    label: "解析课件",
    execLabel: "解析课件",
    desc: "解析 PDF、PPTX、DOCX、MD",
    group: "课程学习",
    access: "流程",
    kind: "管线阶段",
    input: "课件文件",
    description: "读取课件内容，为复习文档生成准备资料。",
    mountSceneKeys: ["course-review"],
  },
  {
    id: "plan_review",
    label: "规划大纲",
    execLabel: "规划大纲",
    desc: "规划章节与小节",
    group: "课程学习",
    access: "流程",
    kind: "管线阶段",
    input: "课件解析结果",
    description: "根据课件内容规划复习文档的章节与小节。",
    mountSceneKeys: ["course-review"],
  },
  {
    id: "write_section",
    label: "写入小节",
    execLabel: "写入小节",
    desc: "逐节生成复习正文",
    group: "课程学习",
    access: "写入",
    kind: "管线阶段",
    input: "小节标题与资料",
    description: "按大纲逐节生成复习正文并暂存。",
    mountSceneKeys: ["course-review"],
  },
  {
    id: "batch_commit",
    label: "提交课程",
    execLabel: "提交课程",
    desc: "统一提交课程版本",
    group: "课程学习",
    access: "写入",
    kind: "管线阶段",
    input: "暂存正文",
    description: "在全部小节完成后统一提交章节与课程版本。",
    mountSceneKeys: ["course-review"],
  },
  {
    id: "vision-transcribe",
    label: "视觉转写",
    execLabel: "视觉转写",
    desc: "识别图片与扫描页文字",
    group: "通用",
    access: "只读",
    kind: "AI 能力",
    input: "图片、PDF 扫描页",
    description: "识别图片、PDF 扫描页与课件插图上的文字。",
    mountSceneKeys: ["vision-transcribe"],
  },
] as const satisfies readonly ToolMetadata[];

export type ToolId = (typeof TOOL_METADATA)[number]["id"];
export type ArtifactToolId = Extract<ToolId, "write_doc" | "write_chapter">;

export const AI_TOOL_CATALOG: Record<ToolId, ToolMetadata> = Object.fromEntries(
  TOOL_METADATA.map((meta) => [meta.id, meta]),
) as unknown as Record<ToolId, ToolMetadata>;

export const ARTIFACT_TOOL_IDS = new Set<ToolId>(["write_doc", "write_chapter"]);
