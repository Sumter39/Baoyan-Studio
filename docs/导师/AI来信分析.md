# AI 来信分析

> 侧栏抽屉底部「AI 助手」固定块（`advisor-analysis-footer.tsx`）：未分析来信（红徽标）/ 待确认草稿（蓝徽标）两行统计 + 黑色分析 CTA +「绑定收件邮箱」入口。统计来自根布局计数（`aiUnanalyzed` / `aiDrafts`）。

## 入口行为

- **只有黑色 CTA 弹确认框**（耗时动态预估）；点「未分析来信」统计行不弹框，经 `advisors:unanalyzed` 事件让主界面切到「未分析」过滤视图（强制展开全部层级）。
- 确认弹窗动态预估：`GET /api/ai/analyze-advisors` 拉历史平均单导师耗时（AiUsage）× 待分析导师数 ÷ 4 路并发，显示「预计约 N」；无历史数据回退「约 1–2 分钟」。
- 分析以 SSE 推送（`start` / 每位导师 `progress` / `end` 汇总），CTA 内嵌进度填充条，文字「分析中 done/total · 约剩 N」（剩余时间 = 已耗时/已完成 × 剩余）。URL 带 `?mockProgress` 走假进度演示，不调模型不写库。

## 分析管线（POST /api/ai/analyze-advisors）

1. 取该导师全部来信，**只留有未分析来信的组**；未分析来信（`aiAnalyzedAt` 为空，全量不设上限）作【待分析来信】，正文先经 `lib/mail-quote.ts` 的 `splitQuoted` **剥掉回复底部嵌的原文引用**再截 1600 字——同一段原文不随引用重复进提示词，截断预算留给真正的新内容。
2. 最近 3 封已分析回信作【背景】、已保存备注与档案字段一并进提示词，明确标注背景段不参与提取。
3. LLM 结构化抽取走 **tool call 模式**（SiliconFlow openai-compatible 不支持 json_schema 响应格式，用 `generateText` + `tool` + `toolChoice: "required"`）→ 产出**草稿**（`AdvisorAiDraft`，status=pending）→ 主页自动弹确认面板。
4. 分析完成只把**本次未分析**的来信标记已分析（背景信早已标记，不重复动）；**按导师去重**：每位导师只保留一条 pending 草稿——已有则合并（新结论覆盖同字段、备注整块替换、mailIds 并集），不新建重复草稿。

**抽取规则（写进提示词）**：只依据来信原文、绝不推测；职称/研究方向从来信落款签名提取，与现有值冲突以最新来信为准；招生情况需明确表述（欢迎报考→明确招生、没名额→名额已满）；老师意向给建议值（愿意接收→已接受、明确拒绝→已婉拒、回过信意向不明→待确认）；备注每行一条「[类型] 内容」（类型两三个字），只记档案里没有的**增量信息**，已存字段不重复，精炼到关键词不带客套评价；每个字段改动附来信原文依据（evidence）。

## 确认面板（ai-draft-sheet.tsx，右侧滑出）

- **多选/全选批量处理**：勾选状态存 localStorage（离开再回来保留，首次默认全不选）；未选中白底浅描边、选中黑描边，整卡可点。
- 每张卡片 = 复选框 + 导师名 + 字段改动行（旧值划线 → **可编辑新值**：招生/意向是下拉、职称/方向是输入框）+ 证据引用（箭头展开）+「AI 备注」块（AI 生成、可编辑）。
- 保存才写 `Advisor`（用户编辑值优先，**备注整块覆盖**旧值，过时/冲突的旧行随之去掉），忽略则丢弃；两者都把草稿标记 applied/dismissed——**AI 永远不直接写库**。

## 未分析角标与旗帜开关

- 行内红色数字 = 该导师 `aiAnalyzedAt` 为空的来信数，**打开对话不会清零**。
- 行上**旗帜**是双向开关（`POST /api/mail/mark-analyzed`，乐观更新）：有未分析 → 整组标记已人工分析（AI 批量分析跳过）；全部已分析 → 恢复为未分析（AI 可重新分析，适合调整抽取规则后重跑）。主界面顶部「未分析」筛选 pill 与侧栏统计同口径。

## API 与事件

- `POST /api/ai/analyze-advisors`（SSE；body 可传 `advisorId` 定点只析一位）、`GET /api/ai/analyze-advisors`（耗时预估）、`GET/POST /api/ai/resolve-drafts`（草稿列表 / 批量保存+忽略）。
- 事件：`advisors:ai-analyzed`（分析完成 → 主页刷新并弹面板）、`advisors:ai-drafts`（点统计行 → 开面板）；抽屉（`nav-panel`）与页面主体（`advisor-board`）经 window 事件通信。
