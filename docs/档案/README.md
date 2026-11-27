# 档案（/profile）

## 定位

档案页维护一份应用级个人事实：六组可编辑内容加一个荣誉速览。它没有保存按钮，修改后自动写入本地数据库；AI 文书与 AI 工具从这里取数。

## 实际数据边界

- **按应用单例使用，但数据库没有强制单例。** 页面、保存动作和主要读取方都取 `Profile` 第一条记录；`Profile` 没有唯一约束，多条记录时选哪条没有业务保证。
- **当前教育信息写在 `Profile` 中。** schema 另有 `Education` 模型，但当前 `web/src` 没有接入它，不能把「教育背景」区块当成多段教育经历表。
- **`summary` / `tags` 是可见的下游事实，不是当前可编辑项。** 档案表单不收集、`saveProfile` 也不写它们；已有值会被保留，并被文书事实素材与 AI 的 `get_profile` 读取。
- **荣誉速览不复制档案数据。** 它直接聚合材料库的 `Experience` / `Award`；这两类记录不属于 `Profile`，在各自页面维护。
- 家庭成员、学习和工作经历以 JSON 行表存在 `Profile` 中；字段、类型和默认值以 `web/prisma/schema.prisma` 与 `web/src/lib/profile-rows.ts` 为准。

## 代码入口

| 入口 | 职责 |
|---|---|
| `web/src/app/profile/page.tsx` | 请求时读取档案、经历、奖励，渲染表单与荣誉速览 |
| `web/src/features/profile/form.tsx` | 六组表单、自动保存、滚动监听与位置恢复 |
| `web/src/features/profile/fields.tsx` | 普通输入、下拉、年月与地区控件 |
| `web/src/features/profile/tables.tsx` | 两张行表的编辑、增删与 JSON 镜像 |
| `web/src/lib/profile-rows.ts` | JSON 行表解析、字段收窄与空行过滤 |
| `web/src/app/actions.ts` | `saveProfile` 服务端写入与缓存重验 |
| `web/src/features/shell/nav/{areas.tsx,panel.tsx,anchor-scroll.ts}` | 档案锚点定义、高亮与滚动节奏 |

## 专题索引

- [数据与写入边界](./数据与写入边界.md) —— 单例语义、读取方、写入收窄与下游影响
- [表单与输入控件](./表单与输入控件.md) —— 分组表单、隐藏字段、年月与地区输入
- [表格编辑与删除](./表格编辑与删除.md) —— JSON 行表、增删、确认与退场
- [自动保存](./自动保存.md) —— 防抖、保存提示、失败与卸载行为
- [锚点导航与位置记忆](./锚点导航与位置记忆.md) —— 内层滚动、侧栏高亮、像素与分区记忆
- [荣誉速览](./荣誉速览.md) —— 只读聚合、固定分类顺序与空态

## 待实现

- 接入 `Education`，或明确合并/迁移方案；当前模型处于未使用状态。
- 决定恢复还是弃用 `summary` / `tags` 的编辑入口；恢复前不得假定档案页能维护它们。
- 补全保存失败反馈和离页前的保存保障；当前实现详见「自动保存」。
