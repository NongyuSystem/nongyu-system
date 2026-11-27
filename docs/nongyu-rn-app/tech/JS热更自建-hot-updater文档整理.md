# JS 热更自建方案 —— hot-updater 官方文档整理

> 用途：给决策/落地评审看的"文档索引 + 关键内容摘编"。
> 官方文档：<https://hot-updater.dev/docs/get-started/introduction> · GitHub：<https://github.com/gronxb/hot-updater> · 文档版本：v1.0（2026-10 抓取）
> 整理人：Agent（内容来自官方文档，未做二次验证；凡"待验证"均标注）

---

## 0. 一句话结论

hot-updater 是 MIT 许可的 React Native OTA 方案，**服务端可以完全跑在我们自己的机器上**（Node + 自有数据库 + 自有对象存储），自带 Web 控制台、Hermes 字节码增量（bsdiff）、灰度/cohort、首启崩溃自动回滚、包签名，**没有母包体积上限**（对比 Pushy 免费版 3MB）。

代价：它是"换原生壳"的改造（原生模块不同），所有用户需重装一次 APK；且项目较新（v1.0），RN 0.86 + 新架构 + Hermes 的组合需先做 PoC。

---

## 1. 文档地图（按主题）

### 1.1 入门

| 页面            | 内容                                                                               | 链接                                                                        |
| --------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Start here      | 上手总览、完成态定义（5 条验收）                                                   | [introduction](https://hot-updater.dev/docs/get-started/introduction)       |
| 用 Agent 自动装 | 让 AI Agent 检查项目→部署基础设施→接线→验证                                        | [ai-agents](https://hot-updater.dev/docs/guides/ai-agents)                  |
| 手动装          | 选基础设施→装包→接 App→验证                                                        | [basic-usage](https://hot-updater.dev/docs/get-started/basic-usage)         |
| 选基础设施      | 托管预设（Cloudflare/Supabase/AWS/Firebase/Vercel/Azure）vs **自建 custom server** | [choose-provider](https://hot-updater.dev/docs/get-started/choose-provider) |
| 安装包清单      | CLI、SDK、build adapter、provider 包；**Node 版本硬要求**                          | [installation](https://hot-updater.dev/docs/get-started/installation)       |
| 接 App          | 客户端 baseURL、API key、原生 bundle 加载                                          | [app-setup](https://hot-updater.dev/docs/get-started/app-setup)             |
| 验证一次 OTA    | 改代码→不重装→生效→再回滚                                                          | [test-ota](https://hot-updater.dev/docs/get-started/test-ota)               |

### 1.2 概念

| 页面                 | 内容                                   | 链接                                                                                       |
| -------------------- | -------------------------------------- | ------------------------------------------------------------------------------------------ |
| How it works         | 核心架构与"是否更新"的判定逻辑         | [how-it-works](https://hot-updater.dev/docs/concepts/how-it-works)                         |
| 自动回滚             | 新包首启校验，启动失败自动回退到可用包 | [automatic-rollback](https://hot-updater.dev/docs/concepts/automatic-rollback)             |
| Release Catalog 契约 | 服务端下发的"清单"结构、路由如何服务它 | [release-catalog-contract](https://hot-updater.dev/docs/concepts/release-catalog-contract) |

### 1.3 自建服务端（本项目要走的路）

| 页面                          | 内容                                                     | 链接                                                                                                                                                                                              |
| ----------------------------- | -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 自建总览                      | 四部件职责、适配器矩阵、运行时策略（clientAccess）       | [custom/overview](https://hot-updater.dev/docs/custom/overview)                                                                                                                                   |
| 自建快速开始                  | Hono + SQLite + R2 的完整可复制示例（服务端+CLI+客户端） | [custom/quick-start](https://hot-updater.dev/docs/custom/quick-start)                                                                                                                             |
| 框架：Hono / Express / Elysia | 三种挂载方式与鉴权中间件顺序                             | [hono](https://hot-updater.dev/docs/custom/frameworks/hono) · [express](https://hot-updater.dev/docs/custom/frameworks/express) · [elysia](https://hot-updater.dev/docs/custom/frameworks/elysia) |
| CLI 配置                      | `standaloneRepository` 指向自建 admin 路由               | [cli-configuration](https://hot-updater.dev/docs/custom/cli-configuration)                                                                                                                        |
| 部署：Docker                  | Dockerfile + Compose（Postgres 示例）                    | [hosting/docker](https://hot-updater.dev/docs/custom/hosting/docker)                                                                                                                              |
| 部署：Vercel                  | Serverless 部署                                          | [hosting/vercel](https://hot-updater.dev/docs/custom/hosting/vercel)                                                                                                                              |

### 1.4 自有数据库适配器

| 适配器                     | 说明                                                  | 链接                                                                                                                                                                                              |
| -------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Kysely                     | **支持 PostgreSQL / MySQL 8.0+ / SQLite**，本项目首选 | [kysely](https://hot-updater.dev/docs/custom/database/kysely)                                                                                                                                     |
| Drizzle / Prisma / MongoDB | 其他 ORM 路线                                         | [drizzle](https://hot-updater.dev/docs/custom/database/drizzle) · [prisma](https://hot-updater.dev/docs/custom/database/prisma) · [mongodb](https://hot-updater.dev/docs/custom/database/mongodb) |
| SQL Export                 | 只导出建表 SQL，自己用迁移工具跑                      | [sql-export](https://hot-updater.dev/docs/custom/database/sql-export)                                                                                                                             |

### 1.5 发布与运营（Workflows / Operate）

| 页面              | 内容                                                          | 链接                                                                                                                                                                |
| ----------------- | ------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deploy            | `hot-updater deploy` 全部选项（rollout/channel/force/target） | [deploy](https://hot-updater.dev/docs/guides/deploy)                                                                                                                |
| 控制更新时机      | `init` 一次，自己决定何时检查/下载/重启                       | [custom-update](https://hot-updater.dev/docs/guides/custom-update)                                                                                                  |
| 默认 Channel      | 壳内嵌的默认通道，与发版对应                                  | [channel-management](https://hot-updater.dev/docs/guides/channel-management)                                                                                        |
| 运行时切通道      | 把单台设备临时挪到别的通道再切回（灰度/内测友好）             | [runtime-channel-switch](https://hot-updater.dev/docs/guides/runtime-channel-switch)                                                                                |
| Rollout & Cohorts | 1%→100% 灰度、设备 cohort 查看与定向                          | [rollout-cohorts](https://hot-updater.dev/docs/guides/rollout-cohorts)                                                                                              |
| Remote Config     | 不发包也能改文案/开关（客户端已内置插件）                     | [remote-config](https://hot-updater.dev/docs/guides/remote-config)                                                                                                  |
| 更新策略          | `appVersion` 手动定版本 / `fingerprint` 按原生指纹匹配        | [app-version](https://hot-updater.dev/docs/guides/update-strategies/app-version) · [fingerprint](https://hot-updater.dev/docs/guides/update-strategies/fingerprint) |
| Bundle Diffing    | 复用设备已有文件 + Hermes bsdiff 补丁，只下变更部分           | [bundle-diffing](https://hot-updater.dev/docs/guides/bundle-diffing)                                                                                                |
| Console           | 控制台本地跑 / 部署给团队用                                   | [console](https://hot-updater.dev/docs/guides/console) · [console-deployment](https://hot-updater.dev/docs/guides/console-deployment)                               |
| Insights          | 更新是否到达、启动、崩溃、失败原因、单机现状                  | [insights](https://hot-updater.dev/docs/guides/insights)                                                                                                            |
| Doctor            | 自检包版本、原生接入、服务端基础设施                          | [doctor](https://hot-updater.dev/docs/guides/doctor)                                                                                                                |
| 存储清理          | 安全回收未被引用的产物                                        | [storage-cleanup](https://hot-updater.dev/docs/guides/storage-cleanup)                                                                                              |

### 1.6 安全

| 页面          | 内容                                                    | 链接                                                                                 |
| ------------- | ------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Security 策略 | 客户端/服务端/管理端凭据各归其位                        | [security](https://hot-updater.dev/docs/policy/security)                             |
| Bundle 签名   | 校验产物完整性、防篡改（本地 PEM / KMS / 远程签名）     | [bundle-signing](https://hot-updater.dev/docs/guides/bundle-signing)                 |
| API Key       | `apiKeys()` 插件保护客户端路由，库里只存 key 的 SHA-256 | [api-key-authentication](https://hot-updater.dev/docs/custom/api-key-authentication) |

### 1.7 客户端 API（Reference）

| 分类 | 关键 API                                                                                                                         |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- |
| 配置 | `HotUpdater.init`、`hotUpdater.wrap`                                                                                             |
| 更新 | `checkForUpdate`、`updateBundle`、`reload`                                                                                       |
| 定向 | `getChannel`、`getDefaultChannel`、`isChannelSwitched`、`resetChannel`、`getCohort`、`setCohort`                                 |
| 进度 | `useHotUpdaterStore`、`addListener`、`isUpdateDownloaded`                                                                        |
| 诊断 | `getAppVersion`、`getBundleId`、`notifyAppReady`、`getActiveUpdateState`、`getInstallId`、`getCrashHistory`、`clearCrashHistory` |
| 插件 | `insights()`、`remoteConfig()`                                                                                                   |

入口：[react-native-api](https://hot-updater.dev/docs/react-native-api)

---

## 2. 核心概念（先理解这 5 个词）

| 术语                | 含义                                                                                        |
| ------------------- | ------------------------------------------------------------------------------------------- |
| **Bundle**          | 一次部署产出的 JS+资源包（HBC 字节码 + 资源清单 + hash）                                    |
| **Release**         | Bundle 的"投放策略"：目标 appVersion/channel、rollout、force、enable                        |
| **Release Catalog** | 服务端为某个 (appVersion, channel, cohort) 编译出的"可下发清单"，客户端请求 `/version` 拿它 |
| **Channel**         | 通道，壳内固化一个默认通道（如 production），可运行时切换                                   |
| **Cohort**          | 灰度分桶；内部把 1%–100% 映射到 1..1000 个数字 cohort，按 Bundle ID 稳定分桶                |

**增量原理**：部署时上传"清单 + 每文件产物"，并尽力生成 Hermes `bsdiff` 补丁（默认开启 `patch.enabled: true`）；客户端能复用本机已有文件，只下差异部分；补丁生成失败不阻塞发布（回退为完整文件）。

**自动回滚**：新 Bundle 首次启动会被原生侧校验，启动失败则回退到上一个可用包，并把该产物 ID 记入"崩溃历史"，后续不再自动尝试（可用 `clearCrashHistory` 手动重试）。

---

## 3. 自建服务端：四部件职责

| 部件                    | 跑在哪           | 职责                                                            |
| ----------------------- | ---------------- | --------------------------------------------------------------- |
| `hot-updater.config.ts` | RN 项目 / 发布机 | 打包、上传产物、通过 `standaloneRepository` 调 admin 接口       |
| `createHotUpdater`      | 服务端项目       | 编译 Release Catalog、暴露 client/admin handlers                |
| Database adapter        | 服务端项目       | 存 Bundle/Release/catalog/channel 等行数据，管 schema 与事务    |
| Storage adapter         | 发布机 + 服务端  | 上传产物、解析下载地址                                          |
| 插件（可选）            | 服务端           | `apiKeys()`（客户端鉴权）、`insights()`（埋点聚合）、自定义路由 |

**两条硬性运行时策略**

1. 客户端路由必须且只能选一种访问策略：`apiKeys()` **或** `clientAccess: "public"`；两者都没有或都有，`createHotUpdater` 直接拒绝启动。
2. `handlers.admin` 必须挂在你自己框架的鉴权之后（Bearer / 内网 / IP 白名单），**admin token 绝不能进 App**。

---

## 4. 最小可用服务端（改编自官方 quick-start）

### 4.1 依赖（服务端工程）

```bash
npm install @hot-updater/server hono @hono/node-server kysely better-sqlite3
# 用 MySQL：npm install mysql2
# 用对象存储：npm install @hot-updater/aws   # S3 兼容（R2/OSS 兼容层）
```

### 4.2 实例化（Kysely + MySQL 变体）

```ts
// src/hotUpdater.ts
import { createHotUpdater } from "@hot-updater/server";
import { kyselyAdapter } from "@hot-updater/server/adapters/kysely";
import { apiKeys, insights } from "@hot-updater/server/plugins";
import { s3Storage } from "@hot-updater/aws";
import { db } from "./kysely"; // Kysely + MysqlDialect

export const hotUpdater = createHotUpdater({
  database: kyselyAdapter({ db, provider: "mysql" }), // "postgresql" | "mysql" | "sqlite"
  plugins: [insights(), apiKeys()],
  storage: s3Storage({ region: "auto", endpoint: process.env.OSS_ENDPOINT /* ... */ }),
});
```

> 官方 SQL 说明：Kysely 适配器支持 PostgreSQL / **MySQL 8.0+** / SQLite；表结构由 `hot-updater db generate|migrate` 生成，不含数据库外键，schema 版本不匹配时服务端先返回 503。

### 4.3 HTTP 入口（Hono）

```ts
// src/index.ts
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { bearerAuth } from "hono/bearer-auth";
import { hotUpdater } from "./hotUpdater";

const app = new Hono();
app.use("/hot-updater/admin/*", bearerAuth({ token: process.env.HOT_UPDATER_ADMIN_TOKEN! }));
app.mount("/hot-updater/admin", hotUpdater.handlers.admin);
app.mount("/hot-updater", hotUpdater.handlers.client);
serve({ fetch: app.fetch, port: 3000 });
```

### 4.4 建表 + 首次生成 API Key

```bash
npx hot-updater db generate src/hotUpdater.ts --yes   # 生成 SQL 供审阅
npx hot-updater db migrate  src/hotUpdater.ts         # 应用 schema（含插件表）
npx hot-updater api-key create --name "Mobile app" src/hotUpdater.ts
```

> API Key 明文只显示一次，库里只存 SHA-256；**不要**把它当 admin 凭据。

### 4.5 CLI 侧配置（RN 工程内）

```ts
// hot-updater.config.ts
import { expo } from "@hot-updater/expo";
import { s3Storage } from "@hot-updater/aws";
import { standaloneRepository } from "@hot-updater/standalone";
import { apiKeys, insights } from "hot-updater/plugins";
import { defineConfig } from "hot-updater";

export default defineConfig({
  build: expo({ sourcemap: false }),
  storage: s3Storage({/* 必须与服务端 storage 一致 */}),
  database: standaloneRepository({
    baseUrl: "https://ota.example.com/hot-updater/admin",
    commonHeaders: { Authorization: `Bearer ${process.env.HOT_UPDATER_ADMIN_TOKEN}` },
  }),
  plugins: [insights(), apiKeys()], // 必须与服务端插件一致
  updateStrategy: "appVersion",
});
```

---

## 5. 客户端接入（Expo 项目）

### 5.1 装包

```bash
pnpm add @hot-updater/react-native
pnpm add -D hot-updater @hot-updater/expo @hot-updater/standalone @hot-updater/aws
```

### 5.2 app.json 加 config plugin（prebuild 时写原生工程）

```jsonc
{
  "expo": {
    "plugins": [
      ["@hot-updater/expo", { "channel": "production", "publicKeyPath": "./keys/public-key.pem" }],
    ],
  },
}
```

选项：`channel`（原生默认通道，默认 production）、`publicKeyPath`（启用签名时必需，≥2048 bit RSA SPKI PEM）。改完需 `npx expo prebuild`。

### 5.3 初始化（只做一次，模块顶部）

```ts
// src/hotUpdater.ts
import { HotUpdater, insights } from "@hot-updater/react-native";

export const hotUpdater = HotUpdater.init({
  baseURL: "https://ota.example.com/hot-updater",
  requestHeaders: { "x-api-key": "<client api key>" },
  plugins: [insights()],
  onError: (e) => console.error("Hot Updater failed", e),
});
```

配置项：`baseURL`（必填，可传函数支持运行时取址）、`plugins`、`requestHeaders`、`requestTimeout`（默认 5000ms）、`onNotifyAppReady`、`onError`。

### 5.4 根组件包装（启动即检查）

```ts
export default hotUpdater.wrap({ updateStrategy: "appVersion" })(App);
```

- 默认行为：检查 → 后台下载 → **下次启动生效**；`--force-update` 的包会拿到 `shouldForceUpdate: true`，由你的代码决定何时 `reload()`。
- 需要自己控制时机（如只在 Wi-Fi、只在启动页）时，改用 `checkForUpdate` / `updateBundle` / `reload`。

### 5.5 版本页可用的诊断 API

`getBundleId()`（当前生效的 Bundle ID，控制台可对照）、`getChannel()`、`getCohort()`、`getAppVersion()`、`getActiveUpdateState()`、`getCrashHistory()`、`useHotUpdaterStore()`（下载进度）。

---

## 6. 发布命令（与我们相关的选项）

```bash
npx hot-updater deploy -p android \
  -t 4.0.4 \
  -c production \
  -r 10 \
  -m "OTA canary"
```

| 选项                       | 含义                                                            |
| -------------------------- | --------------------------------------------------------------- |
| `-p, --platform`           | `ios` / `android`；省略则两平台一次提交（同库同存储才允许）     |
| `-t, --target-app-version` | 目标原生版本（semver，可写 `1.x.x`）                            |
| `-c, --channel`            | 通道，默认 `production`                                         |
| `-r, --rollout`            | 灰度 0–100（内部映射 1000 个 cohort；0=只创建不放出，100=全量） |
| `-f, --force-update`       | 标记"必须立即应用"，客户端拿到 `shouldForceUpdate`              |
| `-m, --message`            | 发布说明（缺省取最新 git commit message）                       |
| `-d, --disabled`           | 创建但禁用（便于先备好包再启用）                                |
| `-o, --bundle-output-path` | 产物目录（单平台输出 `bundle.tar.br`）                          |
| `-i, --interactive`        | 交互式选择                                                      |

其他常用子命令：`bundle show|update|disable|delete|promote`、`hot-updater doctor`、`hot-updater storage prune`。

---

## 7. 与 Pushy 的概念/命令对照

| Pushy                             | hot-updater                        | 说明                                                                        |
| --------------------------------- | ---------------------------------- | --------------------------------------------------------------------------- |
| `pushy uploadApk`（上传基线壳）   | 无对应命令                         | hot-updater 用 `appVersion`（或 fingerprint）匹配原生壳，不需要"上传基线包" |
| `pushy bundle --platform android` | `hot-updater deploy -p android`    | 同时完成打包+上传+发布                                                      |
| `pushy publish <ppk>`             | 同上（`deploy` 内建提交）          | 没有 ppk 母包概念                                                           |
| `pushy selectApp`                 | `-c <channel>` + 配置文件          | 应用维度由配置/通道表达                                                     |
| 控制台灰度比例                    | `-r <1..100>` / cohorts            | 更细：可按 cohort 定向                                                      |
| Pushy 后台"过期包 + downloadUrl"  | `--force-update` + 客户端自定义 UI | 换壳引导靠自己实现                                                          |
| 热更 hash（设置页展示）           | `getBundleId()`                    | 推荐在"设置→版本"页展示，排障神器                                           |
| 增量：bsdiff/hdiff（服务端算）    | 部署时生成 Hermes `bsdiff` 补丁    | 同上思路                                                                    |
| 崩溃自动回滚                      | 内置，首启校验                     | 需正确接 `notifyAppReady`                                                   |

---

## 8. 落到本仓库的改动点（供评审）

| 区域   | 改动                                                                                                                         |
| ------ | ---------------------------------------------------------------------------------------------------------------------------- |
| 依赖   | 移除 `react-native-update`；加 `@hot-updater/react-native` + `hot-updater` / `@hot-updater/expo` / `@hot-updater/standalone` |
| 客户端 | `PushyUpdateProvider` → `src/hotUpdater.ts`（init）+ 根组件 `wrap`；`app/_layout.tsx`、`AppProviders.tsx` 相应替换           |
| 版本页 | `useUpdate()`（Pushy）→ `getBundleId()` / `getChannel()` / `useHotUpdaterStore()`                                            |
| 配置   | 删 `update.json`、`.update`、`.pushy/`；`app.json` 加 `@hot-updater/expo` 插件；新增 `hot-updater.config.ts`                 |
| 原生壳 | `expo prebuild` 重新生成并打新包（**全体用户重装**）                                                                         |
| 服务端 | 新增独立 Node 工程（Hono + Kysely(MySQL) + OSS 存储），部署到自有 ECS，Nginx 反代 + HTTPS                                    |
| 文档   | 摘除/重写 `Pushy版本管理手册.md`、`技术选型.md §7`、`AGENTS.md` 与运维手册相关条目                                           |

**前置硬条件**：hot-updater CLI 要求 **Node ≥ 22.23.4 / 24.22.1 / 26.12.1**（本机当前 22.22.3，需升级）。

---

## 9. 待验证风险（PoC 必须打掉）

1. RN **0.86.2 + 新架构 + Hermes** 的兼容性与增量正确性（文档未声明 RN 上限）。
2. 重新编译**同版本号**的原生壳后，`appVersion` 策略下会不会误投（Pushy 用 buildTime+bundleHash 双重校验，hot-updater 主要靠 appVersion/fingerprint）。
3. 首启崩溃回滚的实际表现（坏包→回滚→不再重试）。
4. 包签名在 Expo prebuild + EAS 流程里的落法（`publicKeyPath` 进 fingerprint）。
5. 自有 MySQL 8 的 schema 迁移与回滚策略（`db migrate` 拒绝跨版本旧库，只能空库起重来）。
6. 存储层选型：OSS 是否可用 S3 适配器直连（签名/预签名 URL 兼容性），否则要写自定义 storage adapter。

---

## 10. 建议阅读顺序

- **决策者（30 分钟）**：1.1 Start here → 1.3 自建总览 → 1.5 Deploy / Rollout → 1.6 Security
- **服务端（2 小时）**：1.3 quick-start → 1.4 Kysely → 1.3 Docker → 1.6 API Key
- **客户端（1.5 小时）**：5.1 装包 → 5.2 插件 → 5.3 init → 5.4 wrap → 1.7 React Native API（诊断类）
- **运营（1 小时）**：1.5 Channel / Rollout & Cohorts / Console / Insights / Doctor

---

## 11. 官方入口汇总

- 文档首页：<https://hot-updater.dev/docs/get-started/introduction>
- 文档索引（给 AI 用）：<https://hot-updater.dev/llms.txt>
- GitHub：<https://github.com/gronxb/hot-updater>
- 许可证：MIT（`@hot-updater/server` / `@hot-updater/console` 附"对外提供托管服务需署名"条款；自用无需署名）
