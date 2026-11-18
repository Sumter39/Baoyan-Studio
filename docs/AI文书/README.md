# AI 文书（/statement）

> 三栏文书工作台：场景 → 事实素材 → LLM 流式生成 → 事实锁校验 → 版本图谱。
> 数据模型：`StatementDoc`（scene/title/content/facts + 目标与导师关联 + headId/lastRestoredAt）+ `StatementCommit`（版本链）。

## 数据依赖

`Profile` / `Experience` / `Award` / `Target` / `Advisor` / `AdvisorMail`（回复场景的往来摘录）/ `StatementDoc`。

## 功能文档

- [场景与会话](./场景与会话.md) —— 五场景、会话列表与默认落位
- [生成与事实锁](./生成与事实锁.md) —— SSE 双流、思考流、ask_user 暂停续跑、事实素材注入、数字校验
- [版本图谱](./版本图谱.md) —— commit 链、服务端 diff、恢复语义
- [正文格式与导出](./正文格式与导出.md) —— 受约束 HTML、复制/下载、放进发送框

## 组件分工

`features/writer/editor/index.tsx` 编排三栏（观战直播 / 流式运行 / 会话存取分别在 editor/ 下 use-spectate / use-run / use-docs 三个 hook）；`panels/sessions.tsx` 会话列表、`panels/params.tsx` 配置卡字段、`panels/composer.tsx` 指令输入框（附件以内嵌芯片插在光标处）、`panels/chat.tsx` 对话流与思考块、`panels/graph.tsx` 版本图谱弹窗；落库/运行注册表/草稿在 `server/`（persist / runs / drafts），SSE 传输层 `stream.ts` 在顶层与 doc-diff 同为两端共用。

## 提示词

五场景模板在 `src/lib/ai/prompts.ts`（writer-*），事实素材块由 `lib/writer/index.ts` 的 `factsBlock` 构造——提示词与事实锁共用同一份素材文本。生成时系统提示词末尾动态拼「本轮可调用工具」清单与查询策略（见[生成与事实锁](./生成与事实锁.md)）。

## 待实现（原「Agent 机制」方案余项）

- ~~`[ASK]` 升级~~ 已完成（2026-11-13）：意图澄清改为 ask_user 工具调用 + 运行快照暂停/续跑（答案不产生用户气泡、跨刷新存活），文本行协议退役；旧兼容分支已删（2026-11-17）。
- 材料文件正文提取：目前 `search_materials` 只到文件元数据，docx/pdf 文本提取入锁是独立功能（底层与课程学习的 sqlite-vec / BGE 计划共用，二期再议）。
- **不做的事**：文件编辑工具链（单文档场景，diff+版本已覆盖）、git 工具化（版本表即快照层）、自建网页搜索。若将来需要联网搜索（院校公开信息查询），走客户端编排：DeepSeek 官方 Search API（约 5 元/1000 次成功请求，需另注册充值）或智谱 `search_std`（0.01 元/次）——SiliconFlow 平台本身无服务端搜索工具（2026-11 查证）。
