# AI 中心（/ai）

> 侧栏底部（原「帮助」占位处），定位是**纯配置管理**：模型、密钥、提示词、消耗明细。具体的 AI 产物（文书、来信分析、对话）在各业务板块内联完成，这里只管「引擎和油表」；唯一的跨模块管理页是存档管理（管 AI 文书的已存档会话）。
> 路由隔离七页：`/ai/model` 模型管理、`/ai/assign` 模型指派、`/ai/tools` 工具箱、`/ai/prompts` 提示词、`/ai/stats` 统计信息、`/ai/usage` 消耗明细、`/ai/archive` 存档管理。栏 2 按「模型 / Agent 能力 / 数据与统计」三组分组（ZCode 设置侧栏同款）。`/ai` 跳回上次所在子页（位置记忆 `ai-page`，`ai/layout.tsx` 落盘），没来过落模型管理。

## 模型层（lib/ai.ts）

- OpenAI 兼容协议（默认 SiliconFlow），**服务商是实体**：`AiProvider`（名称/官网链接/接口地址/API Key 密文，AES-256-GCM 复用 `.mail-secret` 密钥）→ `AiModel`（**完整模型 id 即其身份**，`@@unique([providerId, model])` 同服务商不重复）必属一个服务商。
- 功能 → 模型分配在 `AiSetting`（`feature:<key>` → 模型 id）；`modelForFeature(feature)` **每次调用现读配置，保存即生效；未分配返回 null，没有默认兜底**——调用方给出「未分配模型」的引导错误。
- 功能注册表在 `lib/ai-features.ts`；提示词模板在 `lib/ai-prompts.ts`。`/ai/prompts` 页**只读**展示注册表（`renderPrompt()` 渲染，`{变量}` 高亮），**不支持在线修改**——单一事实源在代码库。
- Agent 工具池（只读 5 件）与场景挂载（`AiSetting` 的 `tools:<场景模板 id>` 行，无配置回落代码内 SEED）单一事实源在 `lib/ai-tools.ts`；`/ai/tools` 工具箱页**只读**展示池与挂载矩阵（默认/自定义徽标），不支持在线改名单。

## 功能文档

- [模型与指派](./模型与指派.md) —— 服务商/模型 CRUD、连通测试、功能指派
- [用量统计](./用量统计.md) —— AiUsage 埋点、统计页与明细页
- [存档管理](./存档管理.md) —— AI 文书已存档会话的集中管理（恢复/永久删除/自动存档，ZCode 归档管理同款）

## 踩坑

- SiliconFlow 的 openai-compatible 实现**不支持 json_schema 响应格式**（`generateObject` 的 `structuredOutputs` 不可用）——结构化输出一律 `generateText` + `tool` + `toolChoice: "required"`。
- SiliconFlow 对 DeepSeek-V4.1-Flash 只回 `totalTokens`（入/出拆分为 0），页面做了「—」与「模型仅回报总量」兼容展示。

## 待实现

- 事实注入：对话时从 Prisma 组装档案/经历/奖励事实进系统提示词；生成后抽取校验（事实锁）。
- Agent 工具循环：结构化直查（Prisma 工具）+ `maxSteps`；AI 导入老师（粘贴文本/网页正文 → 结构化抽取 → 预填抽屉 → 人工确认落库）。
- 知识库向量检索：非结构化材料文件走 `sqlite-vec`（建在现有库）；结构化数据一律 Prisma 直查，不走向量。
- 全局开关：各板块 AI 功能启停。
