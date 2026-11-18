# 院校（/targets）

> 推免申请进度台。一次投递 = 一所学校（`Target`：批次、校级材料），学校下挂多个报考专业（`TargetMajor`：学院、专业、学位、进度链、报名截止、附件）。
> 常量 `lib/targets/`，视图模型 `features/targets/rows.ts`，路由高亮 `lib/targets/last-route.ts`。

## 推免流程（阶段划分依据）

| 批次 | 时间 | 说明 |
|---|---|---|
| 夏令营 | 4–7 月 | 名额最多，优营 ≈ 预录取意向 |
| 预推免 | 8–9 月 | 招生主战场，多数人实际走这一批 |
| 九推 | 9 月下旬–10 月 20 日 | 系统开放后的补录，名额少 |

专业进度链（`TargetMajor.status`）：`已报名 → 进入复试/未进复试 → 优营/候补/不通过`。

## 路由

五个入口是五个**真路由**，不用 `?open=` 传状态：`/targets`（总览）、`/targets/{camp,pre,jiu,other}`（批次）、`/targets/[id]`（详情，静态段优先不会被 `[id]` 抢走）。`/targets/calendar` 已并入总览，旧链接重定向。

**批次高亮还原**：详情页没有批次信息，用 localStorage 记住最后停留的列表页来还原侧栏高亮与返回箭头目标（`lib/targets/last-route.ts` 的 `useLastTargetsRoute`，`useSyncExternalStore` 实现，不在 effect 里 setState）；直接打开详情页（无历史）时补记为该校所属批次。

**rail 位置记忆**：左缘 rail 点「院校」回到上次停留的批次列表页（同一 `targets:last-route` 记忆，AppRail 用 `useLastTargetsRoute` 响应式取值——rail 不随分区导航重挂，挂载读一次会拿陈旧值）；没来过落总览。栏2的「院校总览」仍直达总览。

## 数据字段

```
Target       school / channel(夏令营·预推免·九推·其它) / materials(已备校级材料 key)
             link(系统报名网址) / sortOrder
             status·applyAt·examAt·resultAt 为遗留列（状态由专业聚合、日期在专业级）
TargetMajor  college / majorName / majorCode / degreeType / direction / noticeUrl
             status(进度链) / applyAt(报名截止) / sortOrder
TargetFile   majorId(null=校级) / docKey(statement·ppt·recommend，空=专业散件) / name / ext / size / storedPath / sortOrder
```

遗留列（界面不再读写，保留免迁移）：`Target.college/majorCode/majorName/degreeType/deadline/note/fileCount/status/applyAt/examAt/resultAt`、`TargetMajor.materials/examAt/resultAt`。

## 功能文档

- [总览与统计](./总览与统计.md) —— 数据总览三格（漏斗 / 批次 / 学位）与统计口径
- [申请日历](./申请日历.md) —— 报名截止月历：着色、悬停卡、月份跳转、弹性高度
- [批次页](./批次页.md) —— 夏令营/预推免/九推/其它四页的学校卡片
- [学校详情页](./学校详情页.md) —— 报考专业、进度 stepper、附件管理

## 数据填充思路

- 学院/专业/代码/学位/方向：逐份对照本地申请表原文填入，**没有「待确认」**；文档没写的代码留空。
- 同一所学校跨批次就是两条 `Target`，互不覆盖；报名截止只取第一轮（分级分批的学校不把第二轮补录当报名截止）；通知站抓不到时 `noticeUrl` 一律取学校官网通知页。
- 真实数据规模与名单见 `docs/测试数据.md`（本地私有）。

## 待实现

- ⬜ 批次下沉到专业级（同校不同学院走不同批次时需要）
- ⬜ 专业拖拽排序
- ⬜ 校名 / 专业名联想补全（接院校库）
- ⬜ pptx 在线预览（docx / doc / pdf / 图片已支持）
