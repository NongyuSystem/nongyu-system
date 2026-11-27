# 农屿 v5 升级方案（基于 v4.0.4 代码基线）

| 项       | 内容                                                                        |
| -------- | --------------------------------------------------------------------------- |
| 文档性质 | 版本级**升级方案总纲**（评估 + 改造落点 + 工作量 + 风险 + 排期），非 spec   |
| 需求来源 | `docs/versions/version5.md`（逐条对照，不做增删改）                         |
| 代码基线 | v4.0.4（`apps/nongyu-rn-app/app.json` `version: 4.0.4` / `versionCode: 8`） |
| 评估日期 | 2026-10-30                                                                  |
| 文档状态 | **待评审**（所有"待拍板"项未决前不进入 spec 阶段）                          |
| 归类     | 基建需求为主（6 项全部属于跨端全局基建，无纯业务需求）                      |

---

## 0. 文档定位与使用约定

1. 本文**只做评估与方案**，不产出 spec、tech、plan，**不改任何代码**。按 SDD（`.agents/skills/sdd-guidelines`），6 项各自仍需走 `PRD → specs → tech → plans → 编码`；本文第 8 节给出映射关系。
2. 文中所有"现状"结论均来自 v4.0.4 源码逐文件核对，**带文件路径 + 行号**，可直接复核；凡未查到的写"未找到"，不做推测。
3. 工作量单位为人日（pd），按"1 人团队 + AI 辅助开发"估算，区间下限≈顺利、上限≈含真机联调与返工；**不含**外部不可控等待（校方系统开放、真机排期）。
4. 与既有文档的关系（**需你确认归属，见 D0**）：
   - `docs/versions/version5.md`：本次需求全集，**唯一权威**。
   - `docs/common/农屿App5版本更新说明.md`：2026-10-28 早期版，只覆盖 3 项（热更新、教务认证、App 内消息渠道），且状态与本文评估不一致（见 §3.3.2 冲突点）。建议本文评审通过后**回填重写**该文档，避免两份 v5 文档并行漂移。

---

## 1. 全局基线事实（影响所有条目的硬前提）

| #   | 维度                   | v4.0.4 事实                                                                                                                                                                                                                                                                   | 证据                                                                                                                                                                                           |
| --- | ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| B1  | App 登录语义           | **服务端零凭证校验**：`POST /api/app/auth/login` 只收「学号 + 姓名 + 档案」，命中即建档/更新并签 JWT。真正的身份校验发生在**客户端直连教务** `check.asp`。                                                                                                                    | `apps/nongyu-node-server/src/modules/auth/service.ts:86`、`.../src/middlewares/auth.ts`                                                                                                        |
| B2  | 账密存储               | 只有一个密码列 `admin_password_hash`，**仅服务管理端**；无 App 密码、无邮箱、无登录方式/首认证来源、无验证码表；`qq` 列存在但无任何绑定入口与验证                                                                                                                             | `apps/nongyu-node-server/migrations/001_initial.sql`（users 表）、最新迁移 `012_user_active_days.sql`                                                                                          |
| B3  | 会话模型               | App JWT HS256 / 60 天；`token_version + current_device_id` 强单设备顶号；Admin JWT 无 exp、不校验设备；App→Admin 走 handoff 免密换票                                                                                                                                          | `src/lib/jwt.ts`、`src/middlewares/auth.ts`、`src/modules/auth/handoffStore.ts`                                                                                                                |
| B4  | 校方链路（4.0.4）      | 教务＝账密直连 `jiaowu.sicau.edu.cn`（GET index.asp 解析 `sign`/`hour_key` → POST check.asp），Cookie 存内存；二课＝独立 `x-access-token`，密码与教务**不相同**。⚠️ **该口令入口已于 2026-10-23 被教务下线，4.0.4 的教务登录当前不可用**                                      | `packages/nongyu-tool-jiaowu/core/login/index.ts:300`、`packages/nongyu-tool-second/core/utils/request.ts`（口令下线事实见 `origin/test` 分支 `docs/nongyu-rn-app/tech/教务鉴权方案.md` §9.1） |
| B5  | 统一认证 / webvpn      | 4.0.4 分支 **0 实现**；`origin/test` 分支**已实现并真机验证 CAS 统一认证**（2026-10-24）；**webvpn 在 test 分支仍为零实现**                                                                                                                                                   | 见 B15                                                                                                                                                                                         |
| B6  | 埋点                   | `event_type` 仅 6 种（screen_view/button_click/perf/app_open/heartbeat/crash）；`perf` 只有 **1 个**事件 `course_week_first_paint`；无 fps/内存/sourcemap；`nongyu-track-contract` 无 dims 结构                                                                               | `apps/nongyu-rn-app/src/modules/telemetry/`、`packages/nongyu-track-contract/src/index.ts`、`.../course/screens/CourseScreen.tsx:296`                                                          |
| B7  | 埋点服务端             | Fastify + better-sqlite3；`events` 表 `CHECK` 硬限 7 种 type / 3 种 platform，扩类型只能重建表；单 writer 有界队列 128                                                                                                                                                        | `apps/nongyu-node-track-server/src/http/routes.ts`、`.../migrations/001_init.sql`、`.../ingest/validate.ts`                                                                                    |
| B8  | 公告                   | 就是 `posts` 里 `post_type='announcement'` 的帖子；**无状态/置顶/生效区间/可见范围/强制弹窗**；`posts` 的 CHECK 只允许 3 种 post_type                                                                                                                                         | `apps/nongyu-node-server/migrations/001_initial.sql:83`、`src/modules/posts/routes.ts:99`                                                                                                      |
| B9  | OTA                    | **2026-10-30 已迁移客户端**：Pushy（`react-native-update`）与 `update.json` 已删除，改为 `packages/nongyu-ota` + `@hot-updater/react-native ^1.1.5`（懒加载、未配置即降级）；node-server 仍只有 `app_versions` 元数据表；**OTA 服务端、灰度下发、签名均未实现**；CD 不覆盖 RN | `packages/nongyu-ota/`、`apps/nongyu-rn-app/src/modules/ota/index.ts`、`docs/nongyu-rn-app/specs/自建OTA客户端接入.md`                                                                         |
| B10 | WebView                | `/web-viewer` 已存在且能用（`react-native-webview 13.16.1`），但**无 Android 返回键联动、无域名白名单、无进度条/JS 桥**；另有 `expo-web-browser` / `Linking.openURL` 两条旁路                                                                                                 | `apps/nongyu-rn-app/src/modules/browser/screens/InAppWebViewerScreen.tsx`、`src/lib/openAppUrl.ts:34`                                                                                          |
| B11 | 邮件通道               | **零基建**（`nodemailer`/`smtp`/`sendMail` 全仓 0 命中）                                                                                                                                                                                                                      | 全仓检索                                                                                                                                                                                       |
| B12 | 运行时环境             | 本机 `node -v` = **v22.22.3**，低于 hot-updater CLI 硬要求 22.23.4                                                                                                                                                                                                            | 实测                                                                                                                                                                                           |
| B13 | 密钥卫生               | **2026-10-30 已处理**：`.tmp-ota/`（Pushy 签名私钥 `android*.ppk` + 3000+ 构建产物）已删除；根 `.gitignore` / `.easignore` 已加 `.tmp-ota/`、`.keys/`（OTA 私钥），公钥 `apps/nongyu-rn-app/keys/public-key.pem` 入库                                                         | 仓库 `.gitignore`、`.easignore`                                                                                                                                                                |
| B14 | 临时验证码             | `OtaCanaryToastHost.tsx` 自标「临时验证代码」，对学号 202308596 弹「测试代码热更新成功」，仍挂在根布局                                                                                                                                                                        | `apps/nongyu-rn-app/src/modules/update/OtaCanaryToastHost.tsx`、`app/_layout.tsx:62`                                                                                                           |
| B15 | `origin/test` 分支现状 | 已有：`core/login/cas.ts`（663 行，取图/解密/换票/两跳回投/会话探测/同源兜底）、`jiaowu-hosted` 服务端托管（AES-256-GCM + ddddocr OCR + 10 分钟会话缓存 + 学号归属校验）。**但未改农屿 `appLogin`（仍零凭证校验）、无 webvpn**                                                | `origin/test` 分支 `packages/nongyu-tool-jiaowu/core/login/cas.ts`、`apps/nongyu-node-server/src/modules/jiaowu-hosted/`、`apps/nongyu-node-server/migrations/013_jiaowu_credentials.sql`      |
| B16 | 农屿无自有 CAS appid   | 只能借教务 appid `b54a2f27-…`；故「农屿统一认证登录」本质＝**用教务 CAS 验证一次学号密码**，而非接入 SSO                                                                                                                                                                      | 同上 §1                                                                                                                                                                                        |

> **一句话结论**：v5 六项里，**学校侧（项一/项二）是"从零重建身份与通道"**，**客户端侧（项三/项四/项五/项六）是"已有骨架但关键能力缺失"**。前者风险在外部不可控，后者风险在工程量与线上兼容。

---

## 2. 总览评估

| 序号 | v5 条目                   | 子项 | 差距                                                    | 外部依赖                           | 建议批次                                    | 工作量 (pd) |
| ---- | ------------------------- | ---- | ------------------------------------------------------- | ---------------------------------- | ------------------------------------------- | ----------- |
| 一   | 用户体系和校方平台独立    | 4    | **大**（服务端无凭证模型；QQ 邮箱本期只留入口）         | **统一认证协议**                   | 批次 2                                      | 13–20       |
| 二   | 校方数据获取链路重写/扩展 | 4    | **中**（CAS 已有验证实现）/ **极大**（webvpn 仍零实现） | **webvpn 形态 / 农屿身份可信边界** | 批次 1（CAS 迁移）+ 批次 3（webvpn 与取数） | 18–34       |
| 三   | JS bundle 热更基建自搭建  | 4    | **极大**（自建侧零实现）                                | hot-updater 与 RN 0.86 兼容性      | 批次 1                                      | 26–38       |
| 四   | 埋点代码全系改造升级      | 4    | 中–大（骨架在，维度缺）                                 | 原生模块（FPS/内存）               | 批次 3                                      | 32–47       |
| 五   | 通知体系扩展              | 4    | 大（弹窗链路全缺）                                      | 无                                 | 批次 4                                      | 13–18       |
| 六   | 网页功能入口              | 2    | 中（页面在，语义缺）                                    | 无                                 | 批次 2 / 任意插空                           | 4–7         |
| —    | **合计**                  | —    | —                                                       | —                                  | —                                           | **106–164** |

> 单人产出按 20 pd/月折算 ≈ **5.5–8 个月**；若项三与项四可并行（第二人手）则压缩到 **3–4.5 个月**。区间上限主要来自项二（webvpn 形态未知）与项四（原生采集）。
> 相比初版（122–190）下调，原因：① QQ 邮箱改为只留入口；② 统一认证已有 `origin/test` 分支验证过的实现可函数级复用。

---

## 3. 逐项评估

### 3.1 项一：用户体系和校方平台独立

#### 3.1.1 v5 要求拆解

| 编号 | 要求                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------ |
| 1-a  | 新用户（库内无此学号）**强制**走川农统一认证                                                                             |
| 1-b  | 老用户（库内有此学号）可用：统一认证 / 农屿密码 / QQ 邮箱验证码，三选一                                                  |
| 1-c  | 农屿密码：用户自设，≥8 位且含大小写+特殊字符；**可不设**（不设则不能用密码登录）；可通过 QQ 邮箱或统一认证重置           |
| 1-d  | QQ 邮箱：需绑定 QQ 号，绑定后可用于登录与重置密码；**不强制绑定**（⚠️ **本次调整为只保留入口、暂不落地实现**，见 3.1.6） |
| 1-e  | 数据大屏新增"农屿密码设置率""QQ 邮箱绑定率"分布图表                                                                      |

#### 3.1.2 现状

| 层     | 现状                                                                                                                                                                                            | 证据                                                                                                    |
| ------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| 服务端 | 无凭证登录（见 B1）；无注册/验证码/找回密码/邮件；限流已有（15min/60/IP）                                                                                                                       | `auth/service.ts:86`、`middlewares/rateLimit.ts`                                                        |
| 数据库 | users 缺 **App 密码列**、**邮箱列**、**验证码/临时凭证表**、**首认证来源字段**                                                                                                                  | `migrations/001_initial.sql`                                                                            |
| App    | 登录页 `app/login.tsx` → `LoginScreen.tsx`；流程 `performJiaowuLogin.ts`（教务校验 → 拉档案 → `appAuthLogin` → 存 SecureStore + MMKV + session）；全局门禁 `AuthRoot.tsx`（未登录只能看登录页） | `src/modules/auth/`、`src/modules/jiaowu/auth/performJiaowuLogin.ts`、`src/components/AuthRoot.tsx`     |
| 管理端 | 登录页 / 用户管理 / 数据大屏 20 卡（性别、学院、年级、校区、设备品牌等分布）                                                                                                                    | `src/pages/DashboardPage.tsx`、`src/components/dashboard/dashboardCharts.ts`、`src/pages/UsersPage.tsx` |

#### 3.1.3 差距清单

| 要求                 | 现状                                                          | 差距         | 改造落点                                                                                         |
| -------------------- | ------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------ |
| 1-a 强制统一认证     | 无统一认证接触点                                              | **大**       | 统一认证能力中枢（见 §4.A）+ `auth/service.ts` + `LoginScreen.tsx`                               |
| 1-b 三选一登录       | 只有一条链，无登录方式分支                                    | **大**       | `auth/routes.ts` / 新 `credentialLogin` 服务                                                     |
| 老/新用户判定        | 现"提交档案即建档"，库无认证来源字段，**判据不可靠**          | **大**       | 迁移新增 `first_auth_source` + 存量清洗                                                          |
| 1-c 农屿密码         | 无列、无接口、无 UI、无强度校验                               | **大**       | 迁移 + `lib/password.ts` + 设置页                                                                |
| 1-c 重置密码         | 无                                                            | 中           | 仅"统一认证"一路（QQ 邮箱一路随 1-d 延期）                                                       |
| 1-d QQ 邮箱绑定+验证 | `qq` 列在但 App 无入口、服务端无验证；`users/me` PATCH 可裸改 | **暂不实现** | 只留入口占位（见 3.1.6）                                                                         |
| 1-d 验证码/发信通道  | 无 SMTP（B11）                                                | **暂不实现** | 随 QQ 邮箱落地时再建（建议届时一次建成，兼作未来通知第二通道）                                   |
| 1-e 大屏分布         | 只有 4 类分布，无密码/邮箱维度                                | 中           | `dashboard/service.ts` + `dashboardCharts.ts` + `DashboardGrid.tsx`；**QQ 绑定率卡先做空态占位** |
| 限流                 | 登录限流已有                                                  | 小           | 复用，补验证码维度                                                                               |

#### 3.1.4 建议方案（分层）

1. **身份模型**（DB，新增迁移 `013_identity_v5.sql`）
   - `users` 增列：`user_password_hash`（独立于 `admin_password_hash`，避免 role=1 双语义）、`email`、`qq_verified_at`、`first_auth_source`（enum：`campus_sso` / `legacy_password` / `qq_mail` / `unknown`）、`password_updated_at`。
   - 新表：`login_verifications`（`purpose`：`login`/`reset`/`bind`，`code_hash`、`expires_at`、`attempts`、`consumed_at`）、`credential_login_logs`（可选，审计用）。
2. **凭证层**：`lib/password.ts` 扩展 `hashUserPassword` / `verifyUserPassword`（bcryptjs 已有）+ 强度校验函数（服务端唯一真相，客户端复用同一规则常量）。
3. **登录方式路由**：`POST /api/app/auth/login` 拆成明确的三种入参形态（`campusSso` / `password` / `qqMailCode`），服务端**必须**对后两者做真实凭证校验；统一认证分支校验票据后建档/更新。
4. **解耦**：`isAuthenticated` 与「已连校方（`campusLinked`）」拆成两个状态；App 门禁从"未登录只能登录页"改为"登录即进门，校内功能按 `campusLinked` 逐项锁"（`JiaowuServiceList` 已有逐项锁先例可复用）。
5. **大屏**：`settings-distribution` 接口扩两个 key，图表沿用现有分布卡形态。
6. **QQ 邮箱（本期只留入口）**：按 3.1.6 的三件套占位，不实现绑定、发信、验证码登录与重置。

#### 3.1.5 风险

| 风险                            | 说明                                                                                                                                                       |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| R1-1 新老判据污染               | 现"提交档案即建档"已把**未经任何认证**的学号写进库。若直接用"库内有学号=老用户"，等于把历史脏数据当白名单。必须先定清洗口径（见 D1）。                     |
| R1-2 存量 qq 无验证             | `users.qq` 有值不代表是本人的 QQ 邮箱，直接开放"QQ 邮箱登录"等于绕过认证。**本期不做该功能，风险暂停**；落地时必须一律视为未绑定。                         |
| R1-3 单设备顶号与新登录方式冲突 | `token_version + current_device_id` 强校验下，同一用户换登录方式登录会顶掉原设备，需确认是否允许（见 D4）。                                                |
| R1-4 密码双轨语义               | role=1 用户同时有"管理端密码"和"农屿密码"，重置入口若混用会造成越权，必须分开（已按独立列设计）。                                                          |
| R1-5 邮件送达率                 | **本期不做，风险推迟**。将来 QQ 邮箱 + 自建 SMTP 易进垃圾箱，需授权码 + SPF，且发送必须限流。                                                              |
| R1-6 统一认证的登录成本         | 教务 CAS 每次登录取票都要图形验证码（B15）。「新用户强制统一认证」意味着首登必须读一次图，是**体验成本而非纯技术成本**；这也是引入农屿密码/QQ 邮箱的动机。 |

#### 3.1.6 本期范围调整：QQ 邮箱只留入口（2026-10-30 确认）

**决策**：QQ 邮箱相关能力（绑定、发信、验证码登录、邮箱重置密码）**本期不实现**，只保留**入口**，为后续落地预留位置，避免到时候又要改登录页与设置页结构。

三件套占位（"入口"的完整含义）：

| 入口类型     | 具体做法                                                                                                                                                                                                                                                              | 落点                                                                                             |
| ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| **页面入口** | ① 登录页第三种登录方式位：显示为「QQ 邮箱验证码登录」tab/按钮，点击弹"功能即将开放"提示；② 我的→设置→账号安全：显示「绑定 QQ 邮箱」行，右侧显示"未绑定 / 即将开放"                                                                                                    | `src/modules/jiaowu/components/`（登录方式位）、`src/modules/settings/screens/`（账号安全）      |
| **代码入口** | ① App API 层预留函数（`requestQqBindCode` / `bindQqMail` / `loginByQqMailCode` / `resetPasswordByQqMail`）抛"未开放"或直接返回 `notImplemented`；② 服务端预留路由组 `/api/app/auth/qq-mail/*`，统一返回 `501 NOT_IMPLEMENTED` + 明确文案；③ DB 预留列（见下）但不写值 | `src/api/appAuth.ts`（或新增 `qqMail.ts`）、`apps/nongyu-node-server/src/modules/auth/routes.ts` |
| **数据预留** | 迁移一次性加列：`email`、`qq_verified_at`（本版恒为 NULL，不做任何写入）；`qq` 列保持现状不动                                                                                                                                                                         | `apps/nongyu-node-server/migrations/013_identity_v5.sql`                                         |

配套口径：

- **登录方式矩阵**本期只有两条实路：统一认证、农屿密码；QQ 邮箱列为"占位项"，不参与服务端登录分支判断。
- **大屏**：`农屿密码设置率` 做成可用图表；`QQ 邮箱绑定率` 做**空态占位卡**（显示"功能未开放"），避免出现"永远 0%"的误导性统计。
- **重置密码**：本期只做"统一认证重置"一路。
- **不做的事**：不建 SMTP、不建验证码表、不改 `users/me` 的 qq 写入校验（该项留作 QQ 邮箱落地时的安全前置）。

#### 3.1.7 待拍板

- **D1 新老用户判据**：A) 仅 `users.student_no` 命中即老用户 / **B) 新增 `first_auth_source`，仅"经统一认证建档"算老用户 + 存量清洗**（推荐 B）
- **D2 农屿密码存储**：A) 复用 `admin_password_hash` / **B) 新增 `user_password_hash`**（推荐 B）
- **D3 QQ 入口占位形态**：**A) 三件套（页面入口 + 服务端 501 路由 + DB 预留列）**（推荐，后续落地零重构）/ B) 只留页面入口，不建路由与列
- **D4 单设备策略**：A) 维持强单设备 / B) 登录方式不影响设备占用
- **D5 未设密码且未绑 QQ 的老用户**：**A) 允许仅用农屿自有功能（广场等）**（推荐，符合 v5 第 10 行）/ B) 强制先完成统一认证
- **D31 大屏 QQ 绑定率卡**：**A) 首版显示空态占位"功能未开放"**（推荐）/ B) 首版不展示该卡，待二期补

---

### 3.2 项二：校方数据获取链路重写或扩展

#### 3.2.1 v5 要求拆解

| 编号 | 要求                                                        |
| ---- | ----------------------------------------------------------- |
| 2-a  | 教务登录链路从「账密直连」改为「基于川农统一认证」          |
| 2-b  | 扩展 webvpn 底层通道，绕开校园网内网限制                    |
| 2-c  | 校内平台信息原聚合教务+二课，现预留扩展接口，暂不接其他平台 |
| 2-d  | 校方认证不再作为农屿登录唯一凭证，仅作为校内功能前提        |
| 2-e  | 实现上**尽量仅改造 `nongyu-tool-jiaowu`**                   |

#### 3.2.2 现状

| 维度                                  | 现状                                                                                                                                                                                                                                                           | 证据                                                                    |
| ------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| 教务认证（4.0.4）                     | `jiaowuLogin`：GET `index.asp` 解析 hidden `sign`/`hour_key` + `ASPSESSIONID*` → POST `check.asp`（GBK 判定），Cookie 与凭据仅存内存。⚠️ **口令入口已被教务下线，当前不可用**                                                                                  | `packages/nongyu-tool-jiaowu/core/login/index.ts:85/300`                |
| 教务认证（`origin/test`）             | 已改 CAS：`getJiaowuCaptcha`（加密信封解密出图）→ 用户输图形码 → `jiaowuLoginByCas` → 回投 `caslogin.asp`（**两跳**才建 ASP 会话）→ `ASPSESSIONID*`；附带同源兜底防带凭证 SSRF、会话探测；**移除静默重登**，改抛 `JiaowuSessionExpiredError`；新增 `crypto-js` | `origin/test` 分支 `packages/nongyu-tool-jiaowu/core/login/cas.ts`      |
| 服务端托管（`origin/test`，可选增强） | `jiaowu-hosted`：AES-256-GCM 可逆存密码 + ddddocr(Python) 过验证码 + 10 分钟会话缓存 + 学号归属校验；密钥留空即关闭能力。**农屿 `appLogin` 未改（仍零凭证校验）**                                                                                              | 同上 §5、test 分支 `apps/nongyu-node-server/src/modules/jiaowu-hosted/` |
| 教务取数                              | `fetchJiaowuHtml` → `core/extractor/*`（14 个解析器）→ `getXxxInfo`；响应拦截器遇「登录超时」自动重登重放一次                                                                                                                                                  | `core/utils/fetchJiaowuHtml.ts:23`、`core/utils/request.ts:174`         |
| 平台抽象                              | **无**：URL 硬编码在各 `core/jiaowu/*.ts`                                                                                                                                                                                                                      | `core/jiaowu/scoreInfo.ts:11`                                           |
| 二课                                  | 独立 `x-access-token` 体系，与教务不共享凭证，只共用学号                                                                                                                                                                                                       | `packages/nongyu-tool-second/core/utils/request.ts:183`                 |
| webvpn                                | 零实现                                                                                                                                                                                                                                                         | B5                                                                      |
| App 调用面                            | `nongyu-tool-jiaowu` 被 **24 个文件** import（RN 23 + `nongyu-agent-sdk` 1），18 个 API **全部在用**；`nongyu-tool-second` 8 个                                                                                                                                | 全仓检索                                                                |
| 服务端参与                            | **不参与**教务取数，无代理、无错误映射                                                                                                                                                                                                                         | `apps/nongyu-node-server/src` 检索                                      |

#### 3.2.3 差距清单

| 要求             | 现状                                                         | 差距                   | 改造落点                                                                          |
| ---------------- | ------------------------------------------------------------ | ---------------------- | --------------------------------------------------------------------------------- |
| 2-a 统一认证     | 4.0.4 账密直连（已失效）；test 分支已有**验证过的 CAS 实现** | **中**（由"极大"下调） | 迁移 `cas.ts` + `core/utils/request.ts` 拦截器改造 + App 桥接（复用边界见 3.2.5） |
| 2-b webvpn       | 零实现                                                       | **极大**               | 传输层，**包内无解**（详见 3.2.4）                                                |
| 2-c 平台扩展接口 | 无 adapter/registry                                          | 中                     | 新增 `core/platform/*` 适配器注册表                                               |
| 2-d 认证解耦     | 单一 `isAuthenticated` 由教务登录置位                        | **大**                 | `src/stores/session.ts`、`AuthRoot.tsx`、`performJiaowuLogin.ts`、`app/login.tsx` |
| 2-e 仅改包内     | 不可行                                                       | —                      | 见 3.2.4                                                                          |

#### 3.2.4 "仅改造 nongyu-tool-jiaowu" 可行性裁定 —— **不可行，必须外溢**

| 外溢原因                                                                                 | 必须触碰的位置                                                                                            |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| webvpn 属**传输层**，包内只有 axios 实例，无原生能力（Android `VpnService` 全仓 0 命中） | `core/utils/request.ts` + 原生模块（Expo module）+ 可能需 Node 中转                                       |
| 统一认证若是 CAS 跳转/验证码页，纯 HTTP 难复刻                                           | 已存在的 `react-native-webview` 页面，或 Node 中转                                                        |
| 2-d 解耦必然是 App 层状态机改造                                                          | App 侧 5–6 个文件（session store / AuthRoot / performJiaowuLogin / login 路由 / jiaowuSession / mmkv 键） |
| 教务改造后页面结构可能变，解析器连带失效                                                 | `core/extractor/*` 14 个解析器（视改造范围）                                                              |
| 农屿密码/QQ 邮箱接口                                                                     | Node `auth` 模块（项一）                                                                                  |

**可零改动的部分（重要收益）**：只要 18 个 API 签名与 `{success, result, message}` 契约保持不变，**24 处调用点、11 张 Agent 卡片、课表仓库、桌面小组件同步、`jiaowu-tools.ts` 全部无需修改**。这是本次改造最大的可控边界，应写进 spec 作为硬约束。

#### 3.2.5 建议方案

1. **抽出「校方统一认证能力」作为共享中枢**（见 §4.A），`nongyu-tool-jiaowu` 与项一的登录都调它，**禁止两处实现**。
2. **包内加平台适配层**：`core/platform/{registry,session,adapter}.ts`，教务成为第一个 adapter；`core/jiaowu/*` 的 URL 从 adapter 取，为将来接其他校内平台留口（对应 2-c）。
3. **认证层可切换**：保留旧账密实现为 `legacy` adapter，新统一认证为 `sso` adapter，按开关灰度（对应"只改包内"的最大化目标 + 回退能力）。
4. **webvpn 通道**：先做 PoC 判定形态（URL 反代 / 服务端中转 / 原生隧道），再定落点（见 D6）。
5. **迁移方式（重要）**：`cas.ts` 的协议实现**函数级复用**，不重写。已真机验证的四个关键点（加密信封 / ticket set 语义 / 两跳回调 / 会话探测）重写等于重踩四个坑，见 3.2.4 与源码 `origin/test:packages/nongyu-tool-jiaowu/core/login/cas.ts`。唯一需要改的是把 `axios.defaults.withCredentials` 从全局改到实例级。
6. **不整分支合并**：test 分支还混有 GitHub Issue 同步、EAS 测试包、推广物料等无关改动，只挑 `nongyu-tool-jiaowu` + RN 桥接两块（若采用托管方案再加 `jiaowu-hosted`）。

#### 3.2.6 风险

| 风险                      | 说明                                                                                                                               |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| R2-1 协议本身已明确       | test 分支已打通（appid / service / 加密信封 / 两跳回调全部有记录），**不再是未知**。新的不确定性转为「农屿侧身份可信边界」（D7）。 |
| R2-2 webvpn 形态未知      | 若需客户端隧道则必须新增原生模块，工作量与 v5 原生发版绑定                                                                         |
| R2-3 多域 Cookie          | 现只认 `ASPSESSIONID`；RN XHR 读不到 `Set-Cookie`，跨域需原生 CookieManager（现无）                                                |
| R2-4 图形验证码是既成事实 | 已确认每次取票都要图形码（不存在免验证码的 CAS REST 路径）→「无静默重登」是硬约束，且直接抬高 v5 项一的登录 UX 成本                |
| R2-5 解析器连带失效       | 教务改造后 14 个 extractor 可能需重写，工作量方差极大（3–10 pd）                                                                   |
| R2-6 构建陷阱             | RN 只吃 `dist/`，改包源码必须 rebuild（已有踩坑记录）                                                                              |

#### 3.2.7 待拍板

- **D6 webvpn 落地层**：A) 包内 URL 重写 / **B) Node 中转** / C) 原生隧道（推荐先 PoC 再定，倾向 B）
- **D7 农屿身份可信边界**（本期最关键的架构决策）：A) 客户端自证（延续 4.0.4/test 分支，改动最小但**可被绕过**，v5"强制统一认证"只是 UI 强制）/ **B) 服务端代跑 CAS（验证码图由服务端取、密码不落库、服务端确认身份后签 JWT）**（推荐）/ C) 服务端凭据托管 + OCR（test 分支 auto-login，体验最好但密码可逆托管 + Python 依赖）
  > 原先「纯 HTTP 复刻 vs 内嵌 WebView」的取舍已被 test 分支实测取代：验证码可直接 HTTP 取图，**不需要 WebView**。
  > 农屿**没有自有 CAS appid**（B16），只能用教务 appid 完成"一次 CAS 校验"，因此三条路线的本质差别是：**谁来跑这次 CAS、密码是否经服务端**。
- **D8 解析器范围**：**A) 先只保登录与核心页，其余观察**（推荐）/ B) 本轮全部对齐
- **D9 二课是否同步迁统一认证**：**A) 本轮不动，维持独立密码**（推荐）/ B) 同步迁
- **D32 是否保留 test 分支的四方式登录矩阵**：**A) 裁剪为单一「统一认证」路径，手机/微信不占首版 UI**（推荐，符合"最小改动"）/ B) 全量保留（`JiaowuLoginPanel` 464 行）

---

### 3.3 项三：JS bundle 代码热更新基建自搭建

#### 3.3.1 v5 要求拆解

| 编号 | 要求                                                   |
| ---- | ------------------------------------------------------ |
| 3-a  | 基于 hot-updater 自建热更新基础设施并验证              |
| 3-b  | 出一版自测流程供手工验证                               |
| 3-c  | 需包含 Pushy 核心功能，尤其灰度                        |
| 3-d  | 客户端 + 服务端代码统一抽成一个包（拟名 `nongyu-ota`） |

#### 3.3.2 现状

| 维度     | 现状                                                                                                                                                 | 证据                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 客户端   | 模块级单例 `new Pushy({ appKey, updateStrategy:'silentAndLater', checkStrategy:'both' })`，appKey 取 `update.json`（按平台）；无 key 则直通 children | `src/modules/update/PushyUpdateProvider.tsx`                        |
| 设置页   | 有/无 Pushy 双分支，`useUpdate()` 取 `currentHash/packageVersion`                                                                                    | `src/modules/settings/screens/VersionSettingsScreen.tsx`            |
| 配置     | `update.json`（appId 33511/33365 + appKey 明文）、`update.json.example`、`.update`（CLI token，已 ignore）、`.pushy/`（已 ignore）                   | 仓库                                                                |
| 管理端   | `/versions` 路由已重定向，Pushy 只剩外链；`docs/nongyu-web-admin/specs/版本管理-Pushy嵌入.md` 状态=已废弃                                            | `src/routes/AuthedApp.tsx:32`                                       |
| 服务端   | 仅 `app_versions` 元数据表 + `GET /api/app/versions/check`，**无 bundle 存储/channel/cohort/rollout**，RN 不调用                                     | `migrations/001_initial.sql:118`、`src/modules/versions/routes.ts`  |
| 发布链路 | `cd.yml` 四 job（site/admin/node/track），**无 RN/OTA**；可复用 `scripts/cd/publish-node.sh` 模式                                                    | `.github/workflows/cd.yml`                                          |
| 研究材料 | **齐全**：官方文档整理 + 核心篇/实战篇中文翻译，已含自建四部件、Kysely(MySQL) 适配、灰度/cohort/回滚/签名/增量结论                                   | `docs/nongyu-rn-app/tech/JS热更自建-hot-updater文档整理.md` 等 3 篇 |
| 代码     | **零**：`pnpm-lock.yaml` 无 hot-updater，无 `nongyu-ota` 包                                                                                          | 本轮检索                                                            |

**与早期 v5 文档的冲突点**：`docs/common/农屿App5版本更新说明.md` §4.2 记载"客户端 bundling / 热更产物产出链路已跑通（`npx expo export` 可稳定出包）"，状态标为"进行中（打包与下发链路已跑通验证，待收尾入库）"。但 v4.0.4 仓库中**不存在任何 hot-updater 依赖、配置或代码**。判定：该进度只发生在**临时环境/未提交分支**，落地时按"从零开始"排期（不扣减工作量）。**需你确认该进度是否可复用（D10）**。

#### 3.3.3 差距清单

| 要求                  | 现状                                      | 差距     | 改造落点                                           |
| --------------------- | ----------------------------------------- | -------- | -------------------------------------------------- |
| 3-a 自建 + 验证       | 零实现                                    | **极大** | 新增 `packages/nongyu-ota-*` + PoC                 |
| 3-b 自测流程          | 仅临时 Toast（B14，待删）                 | **大**   | 新 spec + 手工验证清单                             |
| 3-c 灰度等 Pushy 能力 | 全部依赖 SaaS                             | **极大** | 服务端 rollout/cohort + 客户端 `getCohort`         |
| 3-d 统一抽包          | 客户端散在 `src/modules/update`，服务端无 | **极大** | 见 3.3.4                                           |
| 设置页版本信息        | 已有                                      | 小       | `currentHash` → `getBundleId()`                    |
| 产物托管/下发         | 无                                        | **大**   | storage adapter（S3 兼容）+ bundle 表              |
| 回滚                  | 无（Pushy 后台手工）                      | **大**   | `bundle disable` + 首启自动回滚                    |
| CD 接入               | 无 OTA job                                | 中       | 复用 `publish-*.sh` 加 ota job                     |
| Pushy 清理            | 依赖 + 明文 appKey + 未忽略私钥           | 中       | 移除依赖/`update.json`/`.tmp-ota` 入 ignore（B13） |

#### 3.3.4 "统一抽成 nongyu-ota 包"的落地边界（关键技术裁定）

**结论：不能是一个普通 npm 包。**

- 热更必须由**原生侧**接管 JS bundle 路径、首启校验与回滚（`react-native-update` 本身就是 autolink 原生模块）。纯 TS 包只能包住"检查时机/状态机/版本页展示"。
- 因此推荐：
  - `packages/nongyu-ota-client`：**Expo module**（`expo-module.config.json` + Kotlin/Swift + config plugin + TS 封装），参照现成先例 `apps/nongyu-rn-app/modules/nongyu-android-widget`。
  - `packages/nongyu-ota-server`：纯 TS（`createHotUpdater` 实例、handlers、migration、鉴权），**不得**被 RN 打包引用。
  - 若坚持单包名 `nongyu-ota`，用 exports 子路径 `nongyu-ota/client`、`nongyu-ota/server` 隔离（见 D11）。
- **未知**：workspace 包（`packages/*`）能否被 Expo autolink 直接识别——现有原生模块先例放在 `apps/*/modules/` 内，需 PoC 验证，否则客户端部分只能留在 `apps/nongyu-rn-app/modules/`。

#### 3.3.5 风险

| 风险                                    | 说明                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------- |
| R3-1 RN 0.86.2 + 新架构 + Hermes 兼容性 | 官方文档未声明 RN 上限，**PoC 必须先打掉**                                          |
| R3-2 同版本号重编误投                   | `appVersion` 策略下重编同版本号壳有误投风险（Pushy 用 buildTime+bundleHash 双校验） |
| R3-3 全量重装                           | 换原生壳 = 所有用户需重装一次 APK（Pushy 时代客户端升级路径不能破坏）               |
| R3-4 iOS 边界                           | iOS 不进商店靠侧载，审核边界结论**未找到**；私钥泄露只能发新原生包                  |
| R3-5 环境前提                           | Node 需 ≥22.23.4（现 22.22.3）、MySQL 8.0+、S3 兼容存储                             |
| R3-6 统计口径分裂                       | hot-updater 自带 `insights` 与自研埋点（B6）重叠，需明确唯一口径                    |
| R3-7 私钥卫生                           | `.tmp-ota/*.ppk` 未忽略（B13），**属立即修复项**                                    |

#### 3.3.6 待拍板

- **D10 早期进度复用**：A) 复用临时环境的打包产物链路 / **B) 按从零排期**（推荐 B，稳妥）
- **D11 包形态**：A) 单包 `nongyu-ota` + exports 子路径 / **B) 双包 `nongyu-ota-client` + `nongyu-ota-server`**（推荐 B，隔离 RN 与服务端依赖）
- **D12 服务端挂载**：**A) 挂进现有 `apps/nongyu-node-server`（`/api/ota/*`，复用 MySQL/nginx/CD）**（推荐）/ B) 新建独立 app
- **D13 迁移策略**：A) 一次性切换（全体重装）/ **B) Pushy 与自建并行一个版本过渡**（推荐 B）
- **D14 统计口径**：A) 直接用 `insights` / **B) 只做灰度，统计走自研埋点**（推荐 B，避免三套口径）
- **D15 bundle 签名**：**A) 首版不签名，二期补**（推荐，先降复杂度）/ B) 首版即启用 PEM + CI 注入

---

### 3.4 项四：埋点代码全系改造升级

#### 3.4.1 v5 要求拆解

| 编号 | 要求                                                           |
| ---- | -------------------------------------------------------------- |
| 4-a  | 把 4.0.4 客户端埋点代码抽成独立包（拟名 `nongyu-track-sdk`）   |
| 4-b  | 维度完整覆盖：性能、报错、用户行为                             |
| 4-c  | 性能：从"仅课表首屏"扩展到帧率、堆内存等                       |
| 4-d  | 报错：仍限 JS 层，扩展 sourcemap 映射回源码                    |
| 4-e  | 行为：每日打开次数、当日总停留、行为链路；**全部上新数据大屏** |
| 4-f  | 尽量不影响现有埋点服务端与数据库，只做必要扩展                 |

#### 3.4.2 现状

| 维度       | 现状                                                                                                                                                                                                                                                                                                                                                                                                                   | 证据                                                                |
| ---------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------- |
| 客户端 SDK | 内嵌 `src/modules/telemetry/`（13 文件）：`index`(track/trackClick/measure)、`ids`、`context`、`queue`(MMKV 权威队列/300 上限)、`client`(enqueue/flushPending/shutdownForLogout)、`transport`(裸 fetch)、`sampleRate`(远程采样)、`screenDwell`(可见停留状态机 <300ms 丢弃)、`TelemetryHost`(app_open/screen_view/60s 心跳/10s flush)、`crash`(接管 `ErrorUtils` + Hermes 未处理 Promise)、`reportCrash`(stack 截 2048) | `apps/nongyu-rn-app/src/modules/telemetry/`                         |
| 契约       | 6 种 `event_type`、`TRACK_WEB_INGEST_ALLOWLIST`、`TrackEvent`；**无 dims 结构**                                                                                                                                                                                                                                                                                                                                        | `packages/nongyu-track-contract/src/index.ts`                       |
| 服务端     | Fastify + SQLite；`events` / `user_presence` / `daily_metrics` / `daily_dims` / `meta_jobs`；指标白名单硬编码；Go 版已停用                                                                                                                                                                                                                                                                                             | `apps/nongyu-node-track-server/src/http/routes.ts`、`DEPRECATED.md` |
| 管理端     | 20 卡：5 KPI + 官网 PV + 增长 + DAU/在线峰值趋势 + 活跃排行 + 4 类分布 + 页面使用/停留 + 按钮点击 + 应用性能(p50/p95) + CWV + 错误表                                                                                                                                                                                                                                                                                   | `src/components/dashboard/DashboardGrid.tsx`                        |
| 已有结论   | "不做原生崩溃、不接商用 APM、新增 event_type 须先改契约与 CHECK"                                                                                                                                                                                                                                                                                                                                                       | `docs/nongyu-rn-app/specs/自研埋点SDK一期.md` §3                    |

#### 3.4.3 差距清单

| 要求           | 现状                                             | 差距   | 落点                                         | 触碰服务端/表？ |
| -------------- | ------------------------------------------------ | ------ | -------------------------------------------- | --------------- |
| 4-a 抽包       | 内嵌 13 文件                                     | 中     | 新建 `packages/nongyu-track-sdk`             | 否              |
| 4-c 帧率/内存  | perf 仅 1 事件，fps/memory 0 命中                | **大** | 新采集器（**需原生**）                       | 视 D16          |
| 4-d sourcemap  | 全仓 0 命中；stack 截 2048；`maxPropsBytes=4096` | **大** | 构建产物 + 上传 + 反解；先放宽两处截断       | 是（新表）      |
| 4-e 打开次数   | `app_open` 已上报，未按人按日聚合                | 小     | 日聚合新 key                                 | 否（新 key）    |
| 4-e 当日总停留 | 仅页级 `screen_dwell_avg`                        | 中     | `sum(duration_ms)` 日聚合                    | 新 key          |
| 4-e 行为链路   | 有 `session_id` + `client_ts_ms`，无查询/大屏    | **大** | 服务端窗口查询 + 接口                        | 视 D18          |
| 4-e 大屏       | 无帧率/内存/总停留/链路                          | 中     | `DashboardGrid` + Node 代理 + Track dims     | 是（白名单）    |
| 4-f 低侵入     | —                                                | —      | 优先复用 `perf` + `props`，避免重建 `events` | —               |

#### 3.4.4 抽包可行性

耦合点：`react-native`(Platform/AppState)、`expo-router`(usePathname)、`expo-application`/`expo-device`、`react-native-mmkv`、`@react-native-community/netinfo`、App 内部单例（`appToken`、`appClient`、`session store`、`config/env`）、`theme`(仅 ErrorBoundary UI)。

**无** Sentry 类第三方 APM、**无**原生模块依赖 → 抽包用**适配层注入**（storage / tokenProvider / baseUrl / netInfo / appState / pathname）即可，可行性高。`ErrorBoundary` 只抽无 UI 逻辑，降级 UI 留在 App。**`nongyu-track-contract` 保留为独立契约包**（Track Server 与 Node 也依赖它），SDK 单向依赖它，**不合并**（否则服务端被迫打包 RN 运行时）。

#### 3.4.5 新增能力要点

| 能力       | 要点                                                                                                                                                                    |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 帧率       | RN 无内置 FPS API；JS 侧 rAF 统计会失真 → 需原生（Android Choreographer / iOS CADisplayLink）。建议复用 `event_type=perf` + `props`（p50/p95/掉帧率），**避免动 CHECK** |
| 堆内存     | Hermes 不暴露 `performance.memory` → 必须原生（`Debug.getMemoryInfo` / `task_info`）→ 同样复用 `perf` + props                                                           |
| sourcemap  | 构建期产出 Hermes `.map`，按 `app_version + platform` 上传；**反解前必须先放宽** stack 2048 截断与 `maxPropsBytes`                                                      |
| 打开次数   | 服务端 `COUNT(GROUP BY stat_date,user_id)`，**零客户端改动**                                                                                                            |
| 当日总停留 | 对 `screen_view` 的 leave 事件按人按日求和；进程被杀会丢，需心跳兜底 + 定义口径                                                                                         |
| 行为链路   | **推荐复用现有 `events`**（已有 `session_id` + `client_ts_ms`），服务端窗口查询，不新建链路表（避免双写）                                                               |

#### 3.4.6 风险

| 风险                             | 说明                                                                                       |
| -------------------------------- | ------------------------------------------------------------------------------------------ |
| R4-1 数据量膨胀                  | 帧率/内存若秒级采样，叠 60s 心跳会让 `events` 暴涨；现 purge 仅 30 天                      |
| R4-2 SQLite 写入压力             | 单 writer + 有界队列 128，高频性能事件易触发 `503 QUEUE_FULL`                              |
| R4-3 契约扩张代价                | `events` CHECK 扩 type 只能**重建表**（已有 002/003 两次先例），应极力避免                 |
| R4-4 `daily_dims` 结构表达力不足 | 单 `dim_key` + 单 `dim_value` **无法表达链路**，跨日链路只能另想办法（大屏侧最大结构约束） |
| R4-5 隐私                        | 链路可还原完整操作路径，需定留存期与脱敏边界                                               |
| R4-6 原生发版                    | FPS/内存采集需原生模块 → **v5 必须有一次原生发版，OTA 只能交付 JS**（跨项约束，见 §6）     |

#### 3.4.7 待拍板

- **D16 帧率/内存事件形态**：**A) 复用 `perf` + props（服务端零改表）**（推荐）/ B) 新增 event_type（需重建 events 表）
- **D17 sourcemap 存放**：A) Track SQLite 新表 / **B) 对象存储只存 URL**（推荐，避免 SQLite 存 blob）
- **D18 链路存储**：**A) 复用 events 窗口查询，零新表**（推荐）/ B) 新增 session 序列表
- **D19 性能事件采样**：A) 纳入现有行为类采样门禁 / **B) 独立采样率**（推荐，避免被行为采样稀释）
- **D20 SDK 边界**：**A) 纯 RN 运行时 + 适配层**（推荐）/ B) 含通用核心供 web 端复用

---

### 3.5 项五：通知体系扩展

#### 3.5.1 v5 要求拆解

| 编号 | 要求                                                   |
| ---- | ------------------------------------------------------ |
| 5-a  | 公告升级为「弹窗级」，由后台配置触达范围               |
| 5-b  | 后台可配「是否强制弹窗」；非强制＝保持原公告行为       |
| 5-c  | 强制弹窗：进入 App 后约 10s 弹出，用户可关闭或查看详情 |
| 5-d  | 用户对弹窗的行为需被采集并接入后台分析                 |

#### 3.5.2 现状

| 维度         | 现状                                                                                                                                                                                                   | 证据                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| 数据模型     | `posts`：`post_type CHECK(announcement/feedback/courtyard)`、`subtype`、`title`、`content`、`view_count`、`unique_reader_count`、`deleted_at`、`published_at`；**无状态/置顶/范围/强制/生效区间**      | `migrations/001_initial.sql:83`                                 |
| 已读         | `post_reads`（`uk(post_id,user_id)` + `first_read_at`），只记首读，无「已关闭/不再提示」                                                                                                               | `migrations/001_initial.sql:106`                                |
| 服务端       | `GET /api/app/posts/announcements/latest`（只返 id/title/subtype/publishedAt）；详情即 `recordPostRead`；覆盖率＝unique/countUsers；**latest 无 `published_at <= NOW()` 过滤**（未来时间公告立即生效） | `src/modules/posts/routes.ts:99/440`、`repo.ts:110/187`         |
| 管理端       | 公告编辑仅「子类型/标题/正文/发布时间」四项；列表有阅读量/覆盖率列                                                                                                                                     | `src/components/content/AnnouncementFormDrawer.tsx:92-117`      |
| App 展示     | 首页 `NoticeBar` + `useNoticeBootstrap`（useQuery + focus refetch）→ 公告列表 → 详情；**无弹窗宿主**                                                                                                   | `src/modules/home/components/NoticeBar/`、`app/home/notice.tsx` |
| 全局弹窗基建 | 仅 `AppToastHost`(2500ms 胶囊) 与 `AppConfirmHost`(RN Modal 双按钮、明确不做队列)；`BottomSheetModalProvider` 可用                                                                                     | `src/providers/AppProviders.tsx:52`                             |
| 埋点         | 公告无曝光/点击专项事件；只有通用 `button_click` 静态名                                                                                                                                                | 同 B6                                                           |

#### 3.5.3 差距清单

| 要求                | 现状                         | 差距   | 落点                                             |
| ------------------- | ---------------------------- | ------ | ------------------------------------------------ |
| 5-a 触达范围        | 无字段                       | **大** | 新旁挂表（不改 posts 的 CHECK）                  |
| 5-b 强制弹窗开关    | 无                           | **大** | 同表 + `AnnouncementFormDrawer`                  |
| 5-c 10s 弹窗        | 无宿主                       | **大** | 新建 `NoticePopupHost`，挂 `_layout`             |
| 5-c 非强制＝原行为  | 已满足                       | —      | 复用 NoticeBar/PostFeedList                      |
| 关闭/不再提示       | 无状态                       | 中     | 新状态表 + 弹窗按钮                              |
| 5-d 行为采集 + 分析 | 无                           | **大** | `button_click` 命名 + `notice_user_state` + 看板 |
| 定时/上下线         | 全无（未来时间反而立即生效） | 中     | `start_at/end_at/enabled`                        |
| 阅读统计            | 已有 view/unique/覆盖率      | 部分   | 增曝光数、关闭数                                 |

#### 3.5.4 设计要点

1. **10s 时机**：新建 `src/modules/notice/NoticePopupHost.tsx`，挂在 `AuthRoot` gate **之后**（`AuthRoot.tsx:63` 之前不渲染子树），与 `TelemetryHost` 同级；AppState 起停计时（进后台暂停、回前台重算），仅 `hydrated && isAuthenticated && 非登录页` 计时。
2. **范围建模**：优先**复用 posts**（列表/详情/阅读量链路已通），加旁挂表 `notice_popups(post_id, force_popup, scope, start_at, end_at, enabled)`，**勿改 posts 的 CHECK**。可定向维度仅限 users 现有列（学号/学院/年级/校区/专业/班级/状态）；**版本/渠道无 user 级字段**。
3. **已读/关闭状态**：服务端 `notice_user_state(post_id, user_id, shown_at, closed_at, detail_opened_at)` 为准 + MMKV 本地标记去重兜底（避免每次冷启动重弹）。
4. **埋点**：`button_click` 用 `notice_popup_detail` / `notice_popup_close` / `notice_bar_open`；曝光落 `notice_user_state.shown_at`（不新增 event_type，遵守 SDK 一期约束）。
5. **后台分析落点**：整体曝光/关闭率进 `DashboardPage`（需扩 Track dims 白名单）；单条公告效果建议放**内容管理列表列**（曝光数/关闭率/详情打开率/覆盖率），更贴合运营使用习惯。

#### 3.5.5 风险

| 风险                     | 说明                                               |
| ------------------------ | -------------------------------------------------- |
| R5-1 冷启动时序          | 计时器必须在 gate 之后挂载，否则起点错位           |
| R5-2 幂等                | 无 shown 记录则每次冷启动必重弹                    |
| R5-3 多公告排队          | 无队列/优先级能力，必须定"只取一条"规则            |
| R5-4 与 NoticeBar 不一致 | NoticeBar 取"最新一条"，弹窗若独立取数会两处不一致 |
| R5-5 无审核/预览         | 发布即上线，软删后详情立即 404                     |
| R5-6 离线丢失            | 无网时曝光会丢（track 队列仅积压）                 |

#### 3.5.6 待拍板

- **D21 载体**：**A) 复用 posts + 旁挂表**（推荐）/ B) 独立通知实体
- **D22 首版范围维度**：**A) 全员 + 学院/年级/校区**（推荐）/ B) 再加学号白名单/灰度比例
- **D23 关闭语义**：A) 关闭即永久不弹 / **B) 逐条独立，且每日最多一次**（推荐）
- **D24 弹窗条数**：**A) 只弹最新一条**（推荐首版）/ B) 队列 + 优先级
- **D25 曝光口径**：**A) 仅业务表（state 表）**（推荐）/ B) 业务表 + track 双记

---

### 3.6 项六：网页功能入口

#### 3.6.1 v5 要求拆解

| 编号 | 要求                                                                             |
| ---- | -------------------------------------------------------------------------------- |
| 6-a  | 保留**一个**网页功能入口，App 内 WebView 打开网页，供将来运营活动/网页小游戏扩展 |
| 6-b  | 用户进入网页后，**App 返回操作仅在网页内路由生效，不可直接返回退出网页**         |

#### 3.6.2 现状

| 位置                     | 文件                                                                                                 | 打开方式                              | 已有能力                                                              |
| ------------------------ | ---------------------------------------------------------------------------------------------------- | ------------------------------------- | --------------------------------------------------------------------- |
| `/web-viewer`            | `src/modules/browser/screens/InAppWebViewerScreen.tsx`（路由 `app/web-viewer.tsx`，根 Stack 已注册） | 内嵌 WebView                          | loading 遮罩、错误文案、domStorage、JS、iOS 前进后退手势、ticket 注入 |
| 首页常用网站             | `src/modules/home/components/WebNav/WebNav.tsx:59`                                                   | `openAppUrl`（随偏好内嵌/系统浏览器） | 白名单是**本地常量** `constants/webNav.ts`                            |
| 我的·关于/管理台 handoff | `src/modules/mine/screens/MineScreen.tsx:50/53`                                                      | `openAppUrl` / `forceInApp` + 注入    | ticket 不入 URL                                                       |
| 教务通知/竞赛            | `NoticeScreen.tsx:56`、`CompetitionScreen.tsx:56` 等                                                 | `expo-web-browser`（系统浏览器）      | —                                                                     |
| Agent `web_nav_open`     | `src/modules/home/agent/webNavTools.ts:94`                                                           | `openAppUrl`，需审批                  | 仅白名单                                                              |

**关键缺口**：该页**无 `BackHandler`、无 WebView ref / `canGoBack` / `goBack`**（全仓 BackHandler 仅 `app/ai.tsx:172`、`CourseScreen.tsx:562`，均与 WebView 无关）→ 安卓返回**直接关页**。

#### 3.6.3 差距清单

| 要求                   | 现状                                                                        | 差距   | 落点                                |
| ---------------------- | --------------------------------------------------------------------------- | ------ | ----------------------------------- |
| 6-b 返回只在网页内生效 | 无任何联动                                                                  | **高** | `InAppWebViewerScreen.tsx`          |
| 6-a 一个入口           | `/web-viewer` + `expo-web-browser` + `Linking.openURL` 三路并存             | 中     | `src/lib/openAppUrl.ts:34` + 调用点 |
| 域名白名单/外链拦截    | 无 `onShouldStartLoadWithRequest`                                           | **高** | 同页                                |
| JS 桥（小游戏回调）    | 仅单向注入，无 postMessage                                                  | **高** | 同页                                |
| 进度条/UA/Cookie       | 均无                                                                        | 中     | 同页                                |
| iOS 手势               | `allowsBackForwardNavigationGestures` 已开                                  | 达标   | —                                   |
| 入口可配置             | 未找到（常用网站是本地常量；服务端 `open_web_in_app` 字段存在但 RN 不同步） | **高** | 需新增服务端下发接口                |

#### 3.6.4 实现要点

- **复用**：以 `InAppWebViewerScreen` + `openAppUrl` 为唯一通道，逐步收敛 `expo-web-browser`/`Linking` 旁路。
- **Android 返回键**：`onNavigationStateChange` 维护 `canGoBack`；`BackHandler` 内先 `goBack()` 并 `return true`。**历史耗尽时不得 `return false`**（会退出网页，违反 6-b）：建议 toast「再按一次退出网页」保持 `return true`，二次才放行，或由顶栏常驻「关闭」。
- **iOS**：保留手势，用 `canGoBack` 驱动顶栏返回键启用态，避免手势与按钮语义分裂。
- **入口与可配置**：挂「我的·更多服务」或首页卡片；URL 走服务端配置才能不发版换运营页。
- **安全**：`onShouldStartLoadWithRequest` 域名白名单（非白名单交 `Linking` 外开）；JS 桥仅允许白名单 origin；**不复用** handoff 式全局 window 注入给第三方页。

#### 3.6.5 风险

- `predictiveBackGestureEnabled: false`：若后续开预测式返回，`BackHandler` 与 `goBack` 时序需重验。
- 运营 H5 与 App 登录态不同源（未启 `sharedCookiesEnabled`），鉴权需 URL 参数或 JS 桥票据。
- `usesCleartextTraffic: true` 且官网仅 HTTP，白名单含 http 有降级风险。

#### 3.6.6 待拍板

- **D26 入口归属**：**A) 我的·更多服务**（推荐）/ B) 首页卡片
- **D27 历史耗尽**：**A) toast 二次确认退出**（推荐）/ B) 返回键永不退出，仅顶栏关闭
- **D28 路由**：**A) 复用 `/web-viewer` 加参数**（推荐）/ B) 新增独立 Stack 页
- **D29 配置来源**：**A) 新增服务端下发接口**（推荐）/ B) 客户端常量

---

## 4. 跨条目共用基建（v5 文档未点明，但决定排期）

| 编号  | 共用能力             | 涉及条目                                                            | 建议做法                                                                                                                                                                     |
| ----- | -------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **A** | **校方统一认证中枢** | 项一（强制/可选统一认证登录）+ 项二（教务 SSO 链路）                | 抽成单一能力（建议 `packages/nongyu-tool-jiaowu` 内新增 `core/campusAuth/*`，或独立 `nongyu-campus-auth` 包），**禁止两处实现**。这是全版本最关键的去重点                    |
| **B** | **用户圈人 / 分群**  | 项一（大屏分布）+ 项五（公告触达范围）+ 项三（OTA 灰度）            | 项三的灰度是 **hot-updater 自带的设备 cohort**，与业务分群**不是一回事**；业务分群应由服务端统一建模（学院/年级/校区/学号白名单），项五首版直接复用，**不要**为 OTA 再造一套 |
| **C** | **埋点 SDK**         | 项四（本体）+ 项五（弹窗行为分析）+ 项三（更新到达率）              | SDK 抽包应**早于**项五的"行为接入后台分析"；否则项五只能用通用 `button_click` 兜着，二期再迁                                                                                 |
| **D** | **管理端数据大屏**   | 项一（密码/QQ 分布）+ 项四（帧率/内存/停留/链路）+ 项五（弹窗效果） | 统一收口到 `DashboardGrid` + `apps/nongyu-node-server/src/modules/track/*` 代理，避免三套图表标准；Track 侧 `allowedDims` 需一次性扩好                                       |
| **E** | **邮件通道**         | 项一（QQ 邮箱验证码）                                               | 一次建成（SMTP + 限流 + 模板），未来可作通知体系第二通道                                                                                                                     |

> **排期结论**：A 必须先于项一；C 应先于项五的二期；D 建议集中在批次 4 一次性收口；E 随项一做。

---

## 5. 建议批次与关键路径

### 5.1 批次划分

| 批次       | 主题                        | 内容                                                                                                                                                                                        | 交付判据                                        | 估时     |
| ---------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- | -------- |
| **批次 0** | 可行性摸底（P0，先做）      | ① 统一认证协议摸底（抓包/Demo/人工登录流程）② webvpn 形态验证 ③ hot-updater PoC（RN 0.86.2+新架构+Hermes）④ 环境修复：Node 升 ≥22.23.4、`.tmp-ota` 入 `.gitignore`、删 `OtaCanaryToastHost` | 三个"形态/兼容性"结论落文档；环境项合并         | 1.5–2 周 |
| **批次 1** | 认证中枢 + 发版通道（并行） | `4.A` 统一认证中枢；`3` 项三 OTA 全链路（含 `nongyu-ota` 抽包、服务端、灰度、自测流程）；`2.2.5-3` 包内平台适配层预留                                                                       | 能自建发一次灰度 OTA 并回滚；统一认证可拿到会话 | 5–7 周   |
| **批次 2** | 用户体系                    | `1` 项一全量（DB/凭证/三方式/绑定/重置/大屏）+ `6` 项六（小，可插空）                                                                                                                       | 新用户强制 SSO、老用户三选一可用、大屏有分布图  | 4–6 周   |
| **批次 3** | 校方取数                    | `2` 项二剩余（SSO 链路替换、webvpn 通道、解析器兼容、App 解耦）+ `4` 项四埋点 SDK 抽包                                                                                                      | 教务各页与 v4 一致；SDK 独立成包并能上报        | 6–8 周   |
| **批次 4** | 通知 + 埋点扩展 + 大屏收口  | `5` 项五；`4` 项四性能/报错/行为扩展；`4.D` 大屏统一收口                                                                                                                                    | 弹窗公告可配可分析；帧率/内存/停留/链路上屏     | 5–7 周   |

### 5.2 关键路径

```text
批次0 统一认证摸底 ──► 4.A 认证中枢 ──► 项一 用户体系 ──► 项二 校方取数(解耦)
                                    └─► 项二 教务 SSO 链路 ──┘（同一能力）

批次0 hot-updater PoC ──► 项三 OTA ──► 后续所有 JS 修复的快速交付能力

项四 埋点 SDK 抽包 ──► 项五 弹窗行为分析（二期）
项四 原生采集(FPS/内存) ──► 决定 v5 必须有一次原生发版
```

### 5.3 为什么这个顺序

1. **批次 0 必须先做**：统一认证协议、webvpn 形态、hot-updater 兼容性，三者任一为"不可行"都会改变后续方案（例如统一认证带验证码 → 方案从纯 HTTP 切到 WebView，工作量差 2 倍）。
2. **统一认证中枢先于项一**：v5 文档把项一、项二并列，但项一的"强制统一认证"完全依赖项二的统一认证链路，**本质上是一个能力两端使用**。
3. **OTA 早于其他**：它是后续所有变更的交付通道（改一处 JS 不必等商店），越早建成越省事；且它不依赖校方外部系统，风险自控。
4. **项六（WebView）留插空**：4–7 pd，独立无依赖，可作为批次间缓冲。
5. **大屏收口放最后**：三项都有图表诉求，一次性统一标准，避免三次返工。

---

## 6. 全局硬约束与跨项风险

| #   | 约束                                                              | 影响                                               |
| --- | ----------------------------------------------------------------- | -------------------------------------------------- |
| G1  | **FPS/堆内存采集必须原生** → v5 必有一次原生发包，OTA 只能交付 JS | 项三与项四必须协同：OTA 先建好，原生包才能安全迭代 |
| G2  | **身份改造不可回滚**（用户数据 + 登录态语义变化）                 | 项一、项二必须设计灰度开关与旧链路保留             |
| G3  | **外部不可控**：统一认证协议、webvpn 形态、教务页面结构           | 项二工作量方差 26–50 pd，最大                      |
| G4  | **Track 服务端为 SQLite 单 writer**                               | 项四新增高频性能事件有写入瓶颈，需采样与聚合前置   |
| G5  | **契约扩张昂贵**（`events` CHECK 需重建表）                       | 项四尽量复用 `perf` + `props`                      |
| G6  | **用户数据质量**：`users.qq` 无验证、存量"未认证即建档"           | 项一必须清洗口径，否则等于开认证后门               |
| G7  | **环境前置**：Node ≥22.23.4、MySQL 8、S3 兼容存储                 | 项三开工前置                                       |

---

## 7. 待拍板决策汇总（评审时逐条勾选）

| 编号 | 决策                       | 选项                                                                   | 推荐             | 阻塞批次 |
| ---- | -------------------------- | ---------------------------------------------------------------------- | ---------------- | -------- |
| D0   | v5 文档归属                | 保留两份 / 以 `version5.md` 为唯一权威并重写 `农屿App5版本更新说明.md` | 后者             | 0        |
| D1   | 新老用户判据               | 学号命中 / 新增 `first_auth_source` + 清洗                             | B                | 1        |
| D2   | 农屿密码列                 | 复用 `admin_password_hash` / 新增 `user_password_hash`                 | B                | 2        |
| D3   | QQ 入口占位形态            | 只留页面入口 / 三件套（页面 + 501 路由 + DB 预留列）                   | 三件套           | 2        |
| D4   | 单设备策略                 | 维持强单设备 / 登录方式不影响设备占用                                  | A                | 2        |
| D5   | 未设密码且未绑 QQ 的老用户 | 允许仅用自有功能 / 强制先 SSO                                          | A                | 2        |
| D6   | webvpn 落地层              | 包内重写 / Node 中转 / 原生隧道                                        | PoC 后定，倾向 B | 1        |
| D7   | **农屿身份可信边界**       | 客户端自证 / 服务端代跑 CAS / 服务端托管+OCR                           | B                | 1        |
| D8   | 解析器范围                 | 先保登录 / 全部对齐                                                    | A                | 3        |
| D9   | 二课是否迁 SSO             | 不动 / 同步迁                                                          | A                | 3        |
| D31  | 大屏 QQ 绑定率卡           | 空态占位 / 首版不展示                                                  | A                | 2        |
| D32  | 是否保留四方式登录矩阵     | 裁剪为单一 CAS / 全量保留                                              | A                | 1        |
| D10  | 早期热更进度               | 复用临时链路 / 从零排期                                                | B                | 1        |
| D11  | `nongyu-ota` 形态          | 单包 exports / 双包                                                    | B                | 1        |
| D12  | OTA 服务端挂载             | 现有 node-server / 独立 app                                            | A                | 1        |
| D13  | Pushy 迁移                 | 一次性 / 并行一版过渡                                                  | B                | 1        |
| D14  | OTA 统计口径               | `insights` / 自研埋点                                                  | B                | 1        |
| D15  | bundle 签名                | 首版启用 / 二期补                                                      | A                | 1        |
| D16  | 帧率/内存事件形态          | 复用 `perf` / 新 event_type                                            | A                | 4        |
| D17  | sourcemap 存放             | SQLite / 对象存储 URL                                                  | B                | 4        |
| D18  | 行为链路存储               | 复用 events / 新表                                                     | A                | 4        |
| D19  | 性能事件采样               | 并入行为采样 / 独立采样率                                              | B                | 4        |
| D20  | SDK 边界                   | 纯 RN / 通用核心                                                       | A                | 3        |
| D21  | 公告载体                   | posts + 旁挂表 / 新实体                                                | A                | 4        |
| D22  | 公告范围维度               | 全员+学院/年级/校区 / 加白名单                                         | A                | 4        |
| D23  | 公告关闭语义               | 永久不弹 / 逐条独立且每日一次                                          | B                | 4        |
| D24  | 弹窗条数                   | 只弹最新一条 / 队列                                                    | A                | 4        |
| D25  | 曝光口径                   | 仅业务表 / 业务表+track                                                | A                | 4        |
| D26  | 网页入口归属               | 我的·更多服务 / 首页卡片                                               | A                | 2        |
| D27  | 返回键历史耗尽             | toast 二次确认 / 仅顶栏关闭                                            | A                | 2        |
| D28  | 网页路由                   | 复用 `/web-viewer` / 新 Stack 页                                       | A                | 2        |
| D29  | 入口配置来源               | 服务端下发 / 客户端常量                                                | A                | 2        |

---

## 8. 下一步（SDD 落地映射）

| 条目                | 需要你先给的 PRD                                      | spec 目标位置                                                                                                              | tech 是否需要 | plan 目标位置                                 |
| ------------------- | ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ------------- | --------------------------------------------- |
| 统一认证中枢 + 项二 | 统一认证接入 PRD（含协议结论）                        | `docs/nongyu-rn-app/specs/校方统一认证.md`                                                                                 | 是            | `docs/nongyu-rn-app/plans/校方统一认证.md`    |
| 项一                | 已足够（version5.md 第 1–6 行 + 本文决策）            | `docs/nongyu-node-server/specs/农屿账号与多方式登录.md`（服务端）+ `docs/nongyu-rn-app/specs/登录方式与密码邮箱.md`（App） | 是            | `docs/nongyu-node-server/plans/…`             |
| 项三                | 已足够（本文 + hot-updater 三篇研究）                 | `docs/nongyu-rn-app/specs/自建OTA.md`                                                                                      | 是            | `docs/nongyu-rn-app/plans/自建OTA.md`         |
| 项四                | 已足够（version5.md 第 18–23 行）                     | `docs/nongyu-rn-app/specs/自研埋点SDK二期.md`                                                                              | 是            | `docs/nongyu-rn-app/plans/自研埋点SDK二期.md` |
| 项五                | version5.md 第 25 行（建议补"关闭语义/弹窗条数"两条） | `docs/nongyu-rn-app/specs/弹窗级公告.md`                                                                                   | 视需要        | `docs/nongyu-rn-app/plans/弹窗级公告.md`      |
| 项六                | 已足够                                                | `docs/nongyu-rn-app/specs/网页功能入口.md`                                                                                 | 否（小项）    | 并入实施步骤                                  |

> 建议评审顺序：先过 §7 的 29 条决策（尤其 D1/D7/D11/D12/D16），决议落定后再按批次逐项开 spec。**决策未定前不建议动任何代码**（符合 `.agents/rules/开发规范.md` 文档先行）。

---

## 附：本文证据索引（可复核）

- 全局：`apps/nongyu-rn-app/app.json`、`pnpm-workspace.yaml`、`.github/workflows/cd.yml`、`.gitignore`、`apps/nongyu-rn-app/.gitignore`
- 身份：`apps/nongyu-node-server/src/modules/auth/{routes,service}.ts`、`.../src/middlewares/auth.ts`、`.../src/lib/{jwt,password,roles}.ts`、`.../migrations/001_initial.sql`（users）、`apps/nongyu-rn-app/src/modules/auth/`、`.../src/modules/jiaowu/auth/performJiaowuLogin.ts`
- 校方：`packages/nongyu-tool-jiaowu/core/login/index.ts`、`core/utils/{request,fetchJiaowuHtml,cookie,errors}.ts`、`core/extractor/*`、`packages/nongyu-tool-second/core/{login,utils/request,constants}.ts`、`docs/nongyu-rn-app/tech/{教务鉴权方案,二课鉴权方案}.md`
- OTA：`apps/nongyu-rn-app/src/modules/update/`、`apps/nongyu-rn-app/{update.json,eas.json}`、`apps/nongyu-node-server/src/modules/versions/routes.ts`、`docs/nongyu-rn-app/tech/{JS热更自建-hot-updater文档整理,hot-updater文档中文翻译-核心篇,hot-updater文档中文翻译-实战篇}.md`
- 埋点：`apps/nongyu-rn-app/src/modules/telemetry/`、`packages/nongyu-track-contract/src/index.ts`、`apps/nongyu-node-track-server/{src/http/routes.ts,migrations/*,src/ingest/validate.ts}`、`apps/nongyu-web-admin/src/components/dashboard/`、`apps/nongyu-node-server/src/modules/track/`、`docs/nongyu-rn-app/specs/自研埋点SDK一期.md`
- 通知：`apps/nongyu-node-server/migrations/001_initial.sql`（posts/post_reads）、`.../src/modules/posts/{routes,repo}.ts`、`apps/nongyu-web-admin/src/components/content/AnnouncementFormDrawer.tsx`、`apps/nongyu-rn-app/src/providers/AppProviders.tsx`、`.../src/modules/home/components/NoticeBar/`
- 网页：`apps/nongyu-rn-app/src/modules/browser/screens/InAppWebViewerScreen.tsx`、`app/web-viewer.tsx`、`src/lib/openAppUrl.ts`、`src/modules/home/constants/webNav.ts`

---

## 附录 Z：农屿自有登录已于 2026-11-01 撤下（项一 1-c / 1-b 调整）

**结论：当前版本只保留「川农统一认证」一条登录路径，农屿自有登录整体回退。**

原因（审计实测）：`/api/app/auth/login` 只凭客户端自报档案签发身份，攻击者可自签 JWT 后调用 `/password` 改掉**任意学号**的农屿密码（含已设过密码的账号）。因此"首次设置免认证""改密码用新近统一认证"这类判据全部失效——判据本身建立在客户端自证之上。

处理：

- 客户端：登录页「农屿登录」板块、设置页「账号与安全」、相关表单与 API/策略工具**全部删除**；
- 服务端：两个接口代码保留，由 `FEATURE_APP_PASSWORD_LOGIN`（默认 `"0"`）关闭，线上返回 404；数据库两列保留待用；
- 恢复前提：先落地**服务端代验教务身份**（`verify-jiaowu` + 一次性 proof ticket），并把 `/login` 一并接入。

完整记录（已完成清单、漏洞复现、恢复设计、文件清单、决策）见：
[农屿自有登录-尝试记录与后续方案](./农屿自有登录-尝试记录与后续方案.md)

对本文档其它部分的影响：

- §1 的 1-b（三选一）→ 本期只有统一认证一条实路；
- §1 的 1-c（农屿密码）、1-e 的"农屿密码设置率"图表 → **暂缓**；
- §1 的 1-d（QQ 邮箱）→ 仍为"只留入口"且随 1-c 一起暂缓（依赖农屿账号体系）。
