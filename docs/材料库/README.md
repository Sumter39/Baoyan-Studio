# 材料库

材料库把「申请文件」与「可写入文书的事实」放在同一导航族下：文件按文件夹归档，经历与奖励作为事实源维护。字段与关系以 `web/prisma/schema.prisma` 为准。

## 路由与模型职责

| 路由 | 职责 | 模型 |
|---|---|---|
| `/materials?open=<folderKey>` | 查看文件组，上传、替换、派生、预览、下载、排序 | `Material` |
| `/experience` | 维护科研 / 竞赛 / 项目 / 社活事实 | `Experience` |
| `/awards` | 维护奖项及材料证据引用 | `Award` |

`/materials` 本身不是服务端 redirect：缺失或非法 `open` 时渲染客户端 `FolderMemory`，读取 localStorage 的 `materials-folder`，校验后 `router.replace` 到上次文件夹或首个文件夹。

## 单一来源与代码入口

- 文件夹清单只有 `web/src/lib/files/folders.ts` 的 `FOLDERS`，当前为 **9 类**；导航、页头、页面过滤与计数都从它派生。不要另抄文件夹表。
- 页面：`web/src/app/{materials,experience,awards}/page.tsx`；导航计数：`web/src/app/layout.tsx`。
- 文件组与上传：`web/src/features/materials/folder/`、`web/src/lib/files/index.ts`、`web/src/app/api/upload/route.ts`。
- 文件接口：`web/src/app/api/files/`；派生：`web/src/lib/files/derive.ts`、`web/src/features/materials/derive-jobs.ts`。
- 事实行编辑：`web/src/components/award-exp-rows.tsx`、`web/src/app/actions.ts`。
- 预览：`web/src/components/preview/`、`web/src/lib/files/preview-kind.ts`；资产与补丁：`web/scripts/`。

## 专题索引

| 文档 | 内容 |
|---|---|
| [文件夹与导航](./文件夹与导航.md) | 9 类文件夹、位置记忆、侧栏计数 |
| [文件组与存储状态](./文件组与存储状态.md) | 组目录、哈希、过期与缺失 |
| [上传与替换](./上传与替换.md) | 多选上传、部分成功、同步派生、替换语义 |
| [重命名与删除](./重命名与删除.md) | 文件组与事实行的变更边界 |
| [拖拽排序](./拖拽排序.md) | 重叠换位、两套排序接口 |
| [派生管线](./派生管线.md) | Word / PDF 转 PDF 与逐页 PNG |
| [后台任务与进度](./后台任务与进度.md) | 队列、轮询、进程内恢复边界 |
| [预览与下载](./预览与下载.md) | 两套弹窗 API、文件接口、下载语义 |
| [格式预览矩阵](./格式预览矩阵.md) | 扩展名到查看器的分派 |
| [Word 预览兼容](./Word预览兼容.md) | DOC 与 DOCX 的不同预览路径 |
| [查找与缩放](./查找与缩放.md) | PDF / DOM 查找与各引擎缩放 |
| [预览引擎与构建资产](./预览引擎与构建资产.md) | 资产复制与上游补丁 |
| [经历库](./经历库.md) | 经历编辑、自动保存、奖励引用 |
| [奖励库](./奖励库.md) | 奖项编辑与证据校验 |
| [事实引用与下游使用](./事实引用与下游使用.md) | 字符串引用、悬空风险、事实锁 |
| [材料选择与外部复用](./材料选择与外部复用.md) | 文书、邮件与通用选件 |

## 待实现

- PDF / 扫描件 OCR 与关键字段提取；当前派生只出图片，不识别正文。
- Word 不可用时的 DOC / DOCX → PDF 降级转换方案。
