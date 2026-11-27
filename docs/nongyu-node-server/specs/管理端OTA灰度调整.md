# Spec：管理端 OTA 灰度调整（Node + Web Admin）

| 项       | 内容                                                             |
| -------- | ---------------------------------------------------------------- |
| 应用     | `apps/nongyu-node-server`、`apps/nongyu-web-admin`               |
| 需求类型 | **业务**（OTA 基建已就绪，仅补管理入口）                         |
| 依赖     | hot-updater 1.1.5（`@hot-updater/server` 内建 rollout / cohort） |
| 状态     | **已实现**（待人工验收）                                         |
| 日期     | 2026-11-01                                                       |

---

## 1. 背景

自建 OTA 已内建灰度能力：客户端 SDK 读取 native `getCohort()` 并随请求上报，服务端按
release 策略里的 `rollout_cohort_count`（0–1000）判定是否下发新 bundle。**客户端无需改动**，
缺的只是 Web 管理台的操作入口（此前只能 `hot-updater bundle update <id> --rollout 20`）。

## 2. 目标

1. `GET /api/admin/ota/bundles` 每行补 release 摘要，页面可直接显示灰度状态。
2. 新增 `POST /api/admin/ota/bundles/:id/rollout`，支持改百分比 / 启停 / 定向 cohort。
3. Web Admin 热更新页：状态列显示灰度 Tag；行操作新增「灰度」弹窗（Slider + 数字框 + Switch）。
4. 不动 RN App、不动 OTA 存储与上传路由、不新增依赖。

## 3. 边界（非目标）

| 非目标               | 说明                                                  |
| -------------------- | ----------------------------------------------------- |
| 客户端代码           | SDK 已支持 cohort，本期零改动                         |
| 定向 cohort 的 UI    | 后端接口支持 `targetCohorts`，页面本期不提供选择器    |
| release 级多门户选择 | 默认挑「启用中 + 最新」的一条；多 release 场景见 §6.3 |
| 灰度命中率统计       | 用 hot-updater insights / 自研埋点，不在本期          |

## 4. 关键概念：releaseId vs bundleId

- `bundleId`：bundle 表主键，代表**一个安装包**（不可变产物）。
- `releaseId`：release 表主键，代表**一次「向某渠道发布」的策略记录**，`rollout_cohort_count` /
  `target_cohorts` / `enabled` / `revision` 都挂在它上面。

同一个 bundle 可被发布到多个渠道（`promoteRelease` copy），因此 **bundleId : releaseId 是 1:N**。
灰度必须写到 releaseId；管理端路径参数给 bundleId，由服务端反查 release。

## 5. API 契约（信封 `{ code, message, data }`，均需管理员 Bearer 票）

### 5.1 `GET /api/admin/ota/bundles?platform=&limit=&cursor=`

`data.items[]` 在原有 bundle 字段（snake_case）之上拍平 6 个 release 摘要字段：

| 字段                | 类型    | 说明                               |
| ------------------- | ------- | ---------------------------------- |
| `releaseId`         | string  | release 主键                       |
| `channel`           | string  | 渠道**名**（由 `channel_id` 反查） |
| `enabled`           | boolean | release 是否启用                   |
| `rollout`           | number  | 灰度百分比 0–100 整数              |
| `shouldForceUpdate` | boolean | 是否强制更新                       |
| `revision`          | number  | 乐观锁版本号                       |

实现：`core.listReleases({ limit: 200, order: "desc", filter: { kind: "all" } })` 建
`bundleId → release` 映射后合并；**超过 200 条的部分忽略**（行上无这些字段），不报错。

### 5.2 `POST /api/admin/ota/bundles/:id/rollout`

请求体（至少给一个，`releaseId` 可选用于指定具体 release）：

```json
{ "rollout": 20, "enabled": true, "targetCohorts": ["qa"], "releaseId": "可选" }
```

- `rollout`：整数 0–100，服务端 `Math.round(rollout * 10)` 转千分制 `rolloutCohortCount`。
- 取该 bundle 最新 release（指定 `releaseId` 时校验归属），带 `expectedRevision: revision` 调
  `core.updateReleasePolicy`。
- 成功：`data = { rollout, enabled }`（写入后的生效值）。
- 无 release：`404 / 40404 / 该 bundle 没有发布记录，无法调整灰度`。
- 并发冲突（`VERSION_CONFLICT`）：`409 / 40900 / 该发布记录已被其他人修改，请刷新列表后重试`。
- 入参非法：`400 / 40001`（zod 校验）。

## 6. 边界与换算

| 场景              | 行为                                                           |
| ----------------- | -------------------------------------------------------------- |
| `rollout = 0`     | `rollout_cohort_count = 0`，无设备命中（页面显示「已暂停」）   |
| `rollout = 1`     | `= 10`，约 1% 设备命中（SDK 分桶粒度即千分制）                 |
| `rollout = 99`    | `= 990`，页面显示「灰度 99%」                                  |
| `rollout = 100`   | `= 1000`，页面显示「全量」                                     |
| bundle 无 release | 列表行不带摘要字段，页面「灰度」按钮禁用并给出 Tooltip         |
| 并发 revision     | 冲突返回 409，前端提示刷新重试（不覆盖他人修改）               |
| >200 条 release   | 只映射最新 200 条，其余行不显示灰度信息（不报错）              |
| `enabled = false` | release 移出 scope catalog，客户端不再收到该包（≠「0% 灰度」） |

## 7. 前端

- `types/ota.ts`：`OtaBundleRow` 增 `releaseId? / rollout? / revision?`；新增 `OtaRolloutBody` / `OtaRolloutResult`。
- `lib/otaApi.ts`：新增 `setBundleRollout(id, body)`；归一化补 `releaseId` / `rollout` / `revision`。
- `pages/OtaPage.tsx`：状态列灰度 Tag（全量 / 灰度 N%（warning）/ 已暂停）；灰度弹窗
  （Slider 0–100 步长 5 + 数字框联动 + 启用 Switch + cohort 说明文案）；保存后刷新列表。

## 8. 验收

1. 列表能看到 `releaseId / channel / rollout / enabled / revision`。
2. 把灰度从 100 调到 20，页面显示「灰度 20%」，未命中 cohort 的设备不再被下发（新请求）。
3. 调到 0 显示「已暂停」；关掉 Switch 后新请求完全不下发该包。
4. 无发布记录的 bundle 点「灰度」被前端拦截、后端返回 40404。
