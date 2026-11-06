# AI 文书（/statement）

> 三栏文书工作台：场景 → 事实素材 → LLM 流式生成 → 事实锁校验 → 版本留痕。改名前为「AI 对话」（本地模板拼装时代）。

## 已实现

- **五个场景**：套磁信（选导师）/ 回复邮件（选导师 + 意图）/ 个人陈述（选院校）/ 面试介绍（时长）/ 推荐信（老师口吻）。左侧抽屉「场景」组深链直达对应场景（?scene=）。
- **LLM 接入**：`feature:statement-doc` 走模型指派（模型管理页会多出该功能行）；`api/statement/generate` 流式输出（streamText → toTextStreamResponse），编辑区实时打字。
- **事实素材注入**：Profile（含成绩摘要开关）+ 勾选的经历/荣誉 → `lib/statement.ts` 的 `factsBlock` 拼成【事实素材】段；提示词明确「素材里没有的一律不得出现」。
- **事实锁**：生成完成后提取正文数字与素材数字比对，未溯源的数字以红色芯片列出（逐个「认可」入白名单）；有失败数字时保存不受阻但持续提示。
- **版本留痕**：润色/扩写/重写前自动把当前稿压入版本历史；保存时当前稿入档（上限 20 版）；点版本回看内容。
- **落库**：`StatementDoc`（scene/title/content/versions/facts + 目标/导师关联）；右栏文书清单点击载入、✕ 删除（确认弹窗）。
- **导出**：复制全文 / 下载 .txt。
- **回复邮件打通**：回复场景生成后「放进发送框」→ sessionStorage 携带草稿跳转导师页 → 对话面板自动打开并注入主题与正文（不直接发出，仍需确认）。

## 数据依赖

`Profile`（含全部成绩字段）/ `Experience` / `Award` / `Target` / `Advisor` / `AdvisorMail`（回复场景的往来摘录）/ `StatementDoc`。

## 提示词

五场景模板在 `src/lib/ai-prompts.ts`（statement-*），事实素材块由 `lib/statement.ts` 的 `factsBlock` 构造——提示词与事实锁共用同一份素材文本。
