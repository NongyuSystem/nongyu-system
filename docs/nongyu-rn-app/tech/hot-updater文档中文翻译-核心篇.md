# hot-updater 官方文档中文翻译（核心篇）

> 原文：<https://hot-updater.dev/docs/get-started/introduction>（2026-10 抓取，v1.0）
> 说明：这是**逐节对照翻译**，不是摘要；代码块保持原样（注释已尽量译成中文），表格与注意事项一并保留。
> 覆盖范围见文末「未翻译页面清单」，需要可继续补。

---

# 一、开始（Start here）

> 原文：/docs/get-started/introduction

## 什么是 Hot Updater？

Hot Updater 为 React Native 应用提供 JavaScript 与资源（asset）的空中下发（OTA）。**更新基础设施托管在你自己的账号里**——可以用 Cloudflare、Supabase、AWS、Firebase、Vercel、Azure，也可以使用**自建服务器**。原生代码的改动必须重新打原生包。

## 选择你的起点

| 你的任务                          | 从这里开始                                        |
| --------------------------------- | ------------------------------------------------- |
| 让编码 Agent 检查并配置你的项目   | 用 Agent 配置（/docs/guides/ai-agents）           |
| 选择服务商或接入自建基础设施      | 选择基础设施（/docs/get-started/choose-provider） |
| 用终端手动配置 App 与服务端       | 手动配置（/docs/get-started/basic-usage）         |
| 把已有的 v0 项目迁到 v1           | 从 v0 迁到 v1（/docs/guides/upgrade-to-v1）       |
| 把 App 接到你已经准备好的基础设施 | 连接你的 App（/docs/get-started/app-setup）       |
| 证明接入后的 App 能收到更新       | 验证一次 OTA（/docs/get-started/test-ota）        |

## 安装最新稳定版

「安装包清单」页列出了 CLI、SDK、所需的构建适配器（build adapter）、服务商包以及运行时前置条件。若你现有的是 v0 项目，先按迁移指南处理，再改动 SDK 或服务端。

## 配置完成后的样子

无论是 Agent 路径还是手动路径，最终都要达到同样这 5 条验收结果：

1. App 里的 SDK、CLI、插件版本互相兼容；
2. 部署好的服务端有明确的 base URL，且客户端鉴权可用；
3. 一个**原生 Release 包**能加载 Hot Updater，并使用预期的 channel 与兼容目标；
4. 一次 JS/资源改动能通过 OTA 到达，并在 App 应用后可见；
5. 你能在控制台里看到这次更新，验证其回滚行为；若 App 启用了 Insights 插件，还能看到 Insights 上报。

服务端部署、原生启动、OTA 应用是**三项独立的检查**；用 Agent 时应分别报告哪一项通过、还剩哪些原生发版步骤。

## 下一步做什么

- **发更新**：Deploy、Rollout & Cohorts、默认 Channel 配置
- **运维**：Console、托管 Console、Insights、Doctor
- **理解模型**：How it works、自动崩溃回滚、插件系统
- **保护下发**：Bundle 签名、Security 策略

---

# 二、它是怎么工作的（How does it work?）

> 原文：/docs/concepts/how-it-works

## Bundle 模型

一次部署会产生一个 **Bundle**，带一个 ID。部署结果、控制台、`hotUpdater.getBundleId()` 以及所有 `hot-updater bundle` 命令用的都是同一个 ID。

一个 Bundle 隶属于某个 channel（通道）、platform（平台）和"兼容范围"。**支持用策略编辑保持同一个 ID**：目标 app 版本范围、启用状态、灰度、目标分桶（target cohorts）、强制更新标记、发布说明。但 channel、platform、fingerprint 目标**不能**通过策略编辑修改。把 Bundle "promote（提升）"到另一个通道会创建一个新 ID（但不会重复上传字节）。

```text
deploy → ID → bundle show/update/enable/disable/delete/promote
```

## 基础设施

- **Storage（存储）**：存放不可变的 manifest、资源文件和补丁对象。
- **Database（数据库）**：存放 Bundle 的下发设置与内部 catalog 行。
- **Server（服务端）**：为某个 App 的 channel、platform 以及 app-version / fingerprint 范围，提供**可共享、可缓存**的 Release Catalog。
- **Client（客户端）**：用本地状态、灰度分桶与目标分桶，从 catalog 中挑出兼容的 Bundle。

Storage 与 Database 在 `hot-updater.config.ts` 和 服务端的 `createHotUpdater` 中都是"适配器（adapter）"。

> 内部实现：Hot Updater 可以让多个公开 Bundle ID 复用同一份不可变产物（artifact）。这样 promote 时无需复制已上传的字节，策略变更也能在不重建产物的情况下重新编译下发 catalog。内部产物身份只在 Advanced diagnostics 与 artifact 相关命令里以 **Artifact ID** 出现。

## 部署与选择流程

1. `hot-updater deploy` 构建并上传一份不可变产物；
2. 数据库创建公开 Bundle ID 并编译其下发 catalog；
3. App 请求自己 channel / platform / 版本范围 对应的 catalog；
4. 客户端依次评估：兼容性 → 时间顺序 → 灰度 → 目标分桶，然后解析出被选中的产物；
5. 若没有仍可用（enabled）且兼容的 Bundle，就用 App 内置的 Bundle（`BUILTIN`）。

修改灰度、启用状态、强制更新、分桶或说明，**永远不改写已上传的字节**。

`hotUpdater.getBundleId()` 标识的是"被选中的更新"，它可能在下载的代码真正运行前就发生变化。验证下发是否成功时，请用一个"肉眼可见的 App 变化"配合 `getActiveUpdateState()`。

## 两种"回滚"机制

- **运维回滚**：用 `hot-updater bundle disable <id>` 禁用一个 Bundle。受影响的安装会选中上一个兼容且启用的 Bundle，或退回 `BUILTIN`；结果可能因 app 版本、fingerprint、分桶而不同。
- **自动崩溃回滚**：这是独立的一套原生安全机制，会拒绝"启动失败"的产物并恢复上一个安全的本地 Bundle。因此崩溃历史记录里存的是 **Artifact ID**，不是公开 Bundle ID。

---

# 三、自动回滚（Automatic Rollback）

> 原文：/docs/concepts/automatic-rollback

## 什么是自动回滚

自动回滚避免一个坏 OTA 包把用户困在"崩溃—重启—再崩溃"的死循环里。

Hot Updater 会先把刚安装的新 Bundle 以"临时（staging）"状态启动，同时保留上一个已知可用的 Bundle 作为兜底。只有启动成功之后，新 Bundle 才会被标记为安全。

如果你用的是自定义更新流程，请在模块顶部（例如 `src/hotUpdater.ts`）调用一次 `HotUpdater.init()`；SDK 会在内部等待原生侧的启动校验，由你的 App 决定何时检查、何时暂存更新。

## 核心机制

在灰度过程中 Hot Updater 维护两个角色：

- **Staging bundle（暂存包）**：刚安装、等待校验的包；
- **Stable bundle（稳定包）**：上一个已被证明能成功启动的包。

流程如下：

1. **安装更新**：下载好的包成为新的 staging bundle；之前可用的包被保留为兜底（若存在）。
2. **启动 staging bundle**：下次 App 启动时，Hot Updater 优先加载 staging 包。
3. **校验启动**：只要 App 走到"第一次成功渲染"，就视为启动成功；staging 包转为当前受信包。
4. **失败则恢复**：如果在此之前退出或崩溃，staging 包判定为失败；下次启动时自动回到上一个稳定包。

## 什么算"启动失败"？

只要 App 无法完成启动，就算失败。典型情况：

- 启动期 JS 报错；
- 加载新 Bundle 时发生原生崩溃；
- 首屏出现之前的致命错误；
- JS 线程卡死，用户或系统在首帧前杀掉 App。

原生 bundle 加载器会在启动时开始崩溃监控，并在第一帧 React Native 内容出现时把本次启动标记为成功。把 `HotUpdater.init()` 配在模块作用域，可以接上更新请求，并观察/上报这个原生启动结果。

当一次"未校验 staging 包"的启动**有能力显示 UI** 时，Hot Updater 会落一条"启动进行中"记录：Android 上是 Activity 内出现 React Native 视图、或 React Native 加载前已有 Activity 在前台；iOS 上是 App 处于前台。首次出现原生内容会清掉该记录。如果下次冷启动时它还在，即使没有崩溃标记，也会触发回滚。**没有超时机制去打断正在运行的 JS 线程**——恢复发生在 App 重启之后。用户或系统在首帧前终止进程，也算失败启动（哪怕这个包本来能加载完）。

这种"看不出是卡死还是用户提前退出"的启动，只会让该包多获得**一次重试**，而不直接进崩溃历史：恢复的那次会话不会再次安装它，之后的会话可以；如果那次仍然在首帧前结束、或发生崩溃，就进入崩溃历史。

**不显示 UI 的启动不计入**：例如 Android 的 headless JS 任务（如后台推送）、iOS 的后台启动——staging 包会一直挂起，直到一次"有 UI 的启动"校验通过或回滚它。但这类启动里发生崩溃，仍会回滚。

> 这个保护要求**原生包中已包含新版 SDK**；仅靠一个 OTA 包无法给已安装的旧原生二进制加上该能力。

## 首帧之后崩溃

首帧之后崩溃**不会**回滚：此时新包可能已经改写了 App 存储，回到旧包反而不安全（Expo Updates 遵循同样的规则）。

这种崩溃仍可能把用户困住——尤其当崩溃发生在你的"更新流程"内部时，它的 JS 永远跑不到去下载修复包。原生侧为此兜底：当崩溃没有触发回滚时，**无论距首帧多久**，下一次启动会在原生层后台静默查询一次更新（不需要你的 JS），查到的东西会在再下一次启动生效。已经回滚过的崩溃无需查询：恢复出来的包本来就能渲染。要救活这些设备：发一个修复包，或禁用那个坏 Release 让服务端把设备回滚。持续崩溃的设备会在**两次重启内**拿到结果。

这次原生检查会**复现你 App 上一次成功到达服务端的检查**：服务端返回过的每次检查（来自 JS，或 brownfield 场景的原生 `checkForUpdate`），都会把 server、headers、timeout、update strategy 存在设备上；失败的那次检查保留之前存的。从未检查过的设备（比如用户还没同意隐私条款）不会发请求；没崩溃的那次启动也不会发；没有 UI 的启动会等到下一次有 UI 的启动。**debug 包永不执行此检查**（debug 下崩溃属于开发错误）。

## 回滚时发生了什么？

发生回滚时，Hot Updater 会：

- 停止使用失败的 staging 包；
- 存在上一个稳定包时恢复它；
- 没有稳定 OTA 兜底时，回退到内置包（embedded bundle）；
- 把失败的包写入崩溃历史（除非它的首次未完成启动仍给它保留了一次重试）。

通过 `init` 配置里的 `onNotifyAppReady` 观察启动结果：`RECOVERED` 结果会用 `fromBundleId` 标识失败产物、用 `toBundleId` 标识被恢复的产物（可选带各自的 Release ID）。Insights 插件会把这些结果上报到服务端。

## 管理崩溃过的包

### `getCrashHistory()`

返回被标记为失败并已回滚的**产物 ID**（与控制台 Advanced diagnostics 里的 Artifact ID 一致）。

```tsx
import { hotUpdater } from "./hotUpdater";

function checkCrashedBundles() {
  const crashedBundles = hotUpdater.getCrashHistory();
  if (crashedBundles.length > 0) {
    console.log("崩溃过的包:", crashedBundles);
    // 可转发到你的监控系统
  }
}
```

可用于：监控发版健康度、定位线上失败的产物 ID、把回滚事件发给分析/错误追踪系统。

### `clearCrashHistory()`

清空崩溃历史，让之前失败的产物 ID 可以重试。

```tsx
async function retryFailedBundle() {
  hotUpdater.clearCrashHistory();
  console.log("崩溃历史已清空");
}
```

> **警告**：只有在**修好根因之后**才清空，否则同一个坏包会再次被应用。

### 崩溃历史拦截

当某个包在启动时崩溃、或它的第二次启动仍在首帧前结束，Hot Updater 会把**该产物 ID** 加入崩溃历史并禁止再次应用，从而避免同一个坏部署造成循环崩溃。

要发修复版：

1. 在代码里修掉 bug；
2. 重新部署（产生新的产物 ID）；
3. 新产物 ID 会绕过崩溃历史。

注意：把同样的文件 promote、或修改下发策略，都**不会**清掉文件的崩溃历史。

如果排查后确实要重试同一个产物 ID：

1. 先确认这份文件重试是安全的（代码类修复必须发新产物）；
2. 在受影响设备上调用 `clearCrashHistory()`；
3. 重新检查，调用返回的 `updateBundle()` 助手，成功后再 reload。该 Release 必须仍处于启用且对该设备符合条件。

---

# 四、自建服务端总览（Custom server overview）

> 原文：/docs/custom/overview

## 什么时候选自建

当你需要**自己拥有后端代码**、或要接入既有的 ORM、Web 框架、部署流程时，选自建。若官方提供的云预设已经够用，选托管预设。

完整可跑的一条路见「Hono + SQLite + R2 快速开始」。你不必先把所有适配器都评估完；已有后端时，直接挑对应的集成方式，沿用你现有的工具链。

## 架构

| 部件                    | 运行位置          | 职责                                                                            |
| ----------------------- | ----------------- | ------------------------------------------------------------------------------- |
| `hot-updater.config.ts` | RN 项目或发布作业 | 打包 bundle、上传产物、通过 `standaloneRepository` 发送管理请求（带服务端插件） |
| `createHotUpdater`      | 服务端项目        | 编译 Release Catalog，用直连数据库提供 client 与 admin handler                  |
| 数据库适配器            | 服务端项目        | 持久化行数据、准备 schema、原子提交                                             |
| 服务端插件              | 服务端项目        | 给 `createHotUpdater` 加 Insights、API Key，或你自己的表/API/路由               |
| 存储适配器              | 发布作业 + 服务端 | 上传产物、解析下载地址                                                          |

数据库与存储适配器对象直接传给 `createHotUpdater` 和 `defineConfig`。像 `dynamoDB(options)` 这类工厂返回的就是这些对象；构造适配器时捕获 SDK 客户端、绑定与凭据——handler 只接收 Web `Request`。`hot-updater.config.ts` 里也要列出服务端的插件（见 CLI 配置页的"镜像服务端"）。

**移动端用的是"client base URL + client API Key"；CLI 用的是另一套受保护的 admin base URL。admin token 与云凭据只留在服务端与发布环境里。**

## 数据库适配器

按你现有的数据库工具链选：

| 适配器  | schema 准备方式                                                         |
| ------- | ----------------------------------------------------------------------- |
| Kysely  | 生成 SQL 供审阅，然后 `hot-updater db migrate`                          |
| Drizzle | 生成 Drizzle schema，用 Drizzle Kit 应用，然后 `hot-updater db migrate` |
| Prisma  | 生成/合并 Prisma 模型，用 Prisma 应用，然后 `hot-updater db migrate`    |
| MongoDB | 需要副本集或分片集群并开启事务；索引用 `hot-updater db migrate` 应用    |

不用 ORM 的，用「SQL 导出」。

## 服务端框架

把 `handlers.admin` 挂在你框架的鉴权之后，再把 `handlers.client` 挂在 client 根路径上。官方给了 Hono / Express / Elysia 三种配方，每种都说明了中间件与挂载顺序。

handler 的匹配路径是**相对于挂载点**的。例如把 client handler 挂在 `/hot-updater`，就暴露 `/hot-updater/version`；App 的 `baseURL` 应配成 `https://example.com/hot-updater`。对外的路径前缀由你的框架负责。

## 运行时策略

**客户端路由必须且只能有一种访问策略**：加 `apiKeys()` 插件，要求 Release Catalog、产物解析、Insights 摄取、插件客户端路由都带 client key；或者显式设置 `clientAccess: "public"`。两者都没有、或都有，`createHotUpdater` 会拒绝。

| Handler           | 路由与访问                                                                                                                                                             |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `handlers.client` | `/version` 公开；Release Catalog、产物（artifact）、`POST /events`、插件客户端路由按 client 策略鉴权。设备下载产物走的是**存储适配器返回的 URL**，不经过这个 handler。 |
| `handlers.admin`  | Bundle、Release、catalog、Channel 路由，Insights 查询、插件 admin 路由。**必须由你的框架在挂载前完成鉴权。**                                                           |

Insights 由 `insights()` 插件提供。RN App 只有在 `HotUpdater.init` 的 `plugins` 里列了 Insights 客户端插件时才会上报。服务端没装该插件时，相关路由返回 `404`，客户端插件对该运行时停止上报；之后某个运行时若距上次 `404` 已过 24 小时，可以再次尝试。**client API Key 不授予 admin 与 Insights 查询权限。**

## 存储适配器

CLI 里用的存储适配器，必须与服务端 `storage` 里某一项**互相对应**：URI scheme 与 bucket/key 配置都要一致。例如 deploy 用 `s3Storage`，服务端就必须有 `s3Storage`——只搭了 R2 基础设施并**不能**让 `s3://` 与 `r2://` 互通。

存储 URI 形如 `protocol://bucket/encoded/slash/key`。该 scheme 下的读取、下载 URL、精确删除都由适配器负责；不属于它的 HTTP(S) URI 可以直接使用。

可选 S3、R2、Supabase Storage、Firebase Storage；自定义实现遵循 storage 契约。**服务端要部署的包必须装成运行时依赖。**

## CLI 配置

服务端与 schema 就绪后，把 RN 项目的 CLI 接上去：配置准确的 admin 挂载 URL、鉴权 header、与服务端一致的存储位置，以及服务端的插件。

## 部署与验证

用你现有的主机流程，或按 Docker / Vercel 配方部署。验证两件事：`/version` 有响应、未鉴权的 admin 请求被拒绝；然后用验证过的 client URL 与 key 配置 App，最后在 **Release 包**上完成一次 OTA 验证。

---

# 五、自建快速开始（Hono + SQLite + R2）

> 原文：/docs/custom/quick-start

## 你将搭出什么

用 Hono + SQLite + R2 存储搭一个服务端，并接一个 React Native App。

## 开始之前

把**服务端工程与 RN 工程分为两个目录**。安装受支持的 Node 版本（见安装页），准备好带 S3 兼容凭据的 R2 bucket。凭据放在被忽略的本地配置里。

示例用 Bare 构建适配器；Expo 或 Rock 项目请装对应适配器。

## 安装

服务端工程：

```bash
npm install @hot-updater/server @hot-updater/aws hono @hono/node-server kysely better-sqlite3
npm install --save-dev hot-updater @types/better-sqlite3 tsx
```

RN 工程：

```bash
npm install @hot-updater/react-native
npm install --save-dev @hot-updater/bare @hot-updater/aws @hot-updater/standalone hot-updater
```

## 数据库

```typescript title="src/kysely.ts"
import { Kysely, SqliteDialect } from "kysely";
import Database from "better-sqlite3";

export const db = new Kysely<object>({
  dialect: new SqliteDialect({ database: new Database("./data/database.db") }),
});
```

## 定义服务端

```typescript title="src/hotUpdater.ts"
import { existsSync } from "node:fs";
import { createHotUpdater } from "@hot-updater/server";
import { kyselyAdapter } from "@hot-updater/server/adapters/kysely";
import { apiKeys, insights } from "@hot-updater/server/plugins";
import { s3Storage } from "@hot-updater/aws";
import { db } from "./kysely";

if (existsSync(".env.hotupdater")) {
  process.loadEnvFile(".env.hotupdater");
}

export const hotUpdater = createHotUpdater({
  database: kyselyAdapter({ db, provider: "sqlite" }),
  plugins: [insights(), apiKeys()],
  storage: s3Storage({
    region: "auto",
    endpoint: process.env.R2_ENDPOINT,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID!,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY!,
    },
    bucketName: process.env.R2_BUCKET_NAME!,
  }),
});
```

`createHotUpdater` 会挂上更新检查路由与 `/version`；其余能力靠两个插件：

- `apiKeys()`：更新检查、产物解析、Insights 摄取、插件客户端路由都要带 API Key（`/version` 保持公开）；设备从产物解析返回的预签名 URL 下载。数据库里只存 key 的 SHA-256。
- `insights()`：接收 RN App 上报的事件，并在 admin handler 上提供 Insights 查询。

admin 路由由 CLI 的 `standaloneRepository` 使用，挂在**独立的 handler** 上，必须放在框架鉴权之后。

## 服务端入口

```typescript title="src/index.ts"
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { bearerAuth } from "hono/bearer-auth";
import { hotUpdater } from "./hotUpdater";

const app = new Hono();
const adminToken = process.env.HOT_UPDATER_ADMIN_TOKEN;
if (!adminToken) throw new Error("HOT_UPDATER_ADMIN_TOKEN is required");

app.use("/hot-updater/admin/*", bearerAuth({ token: adminToken }));
app.mount("/hot-updater/admin", hotUpdater.handlers.admin);
app.mount("/hot-updater", hotUpdater.handlers.client);

serve({ fetch: app.fetch, port: 3000 }, (info) => {
  console.log(`服务已启动：http://localhost:${info.port}`);
});
```

## 安全设置

推荐自建形态使用 `apiKeys()`。更新检查路由通常对 RN 客户端开放（这是部署决策）：

- `/hot-updater/release-catalogs/*`
- `/hot-updater/artifacts/*`

`/hot-updater/admin/*` 只在显式挂载 `handlers.admin` 的地方存在，**框架中间件必须在挂载前保护每一个请求**（示例用 Bearer）。

`.env.hotupdater`（**务必加入 .gitignore**）：

```bash
R2_ENDPOINT=https://<account-id>.r2.cloudflarestorage.com
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET_NAME=...
HOT_UPDATER_ADMIN_TOKEN=...
```

## 初始化 schema 与 API Key

```bash
npx hot-updater db generate src/hotUpdater.ts --yes   # 生成 SQL 到 hot-updater_migrations/ 供审阅
npx hot-updater db migrate  src/hotUpdater.ts         # 建表（含插件表），写入 settings 行
npx hot-updater api-key create --name "Mobile app" src/hotUpdater.ts
```

schema 未就绪前，handler 一律返回 `503`。API Key 明文**只显示一次**，请立即保存到构建期配置里，不要提交到仓库，也不要当 admin 凭据用。服务端的 `.env.hotupdater` **不会**自动注入到 App。

## 运行

```bash
npx tsx src/index.ts
# 服务在 http://localhost:3000/hot-updater
```

## CLI 配置（RN 工程内）

```typescript title="hot-updater.config.ts"
import { existsSync } from "node:fs";
import { bare } from "@hot-updater/bare";
import { s3Storage } from "@hot-updater/aws";
import { standaloneRepository } from "@hot-updater/standalone";
import { defineConfig } from "hot-updater";
import { apiKeys, insights } from "hot-updater/plugins";

if (existsSync(".env.hotupdater")) {
  process.loadEnvFile(".env.hotupdater");
}

export default defineConfig({
  build: bare({ enableHermes: true }),
  storage: s3Storage({/* 与服务端一致 */}),
  database: standaloneRepository({
    baseUrl: "http://localhost:3000/hot-updater/admin",
    commonHeaders: { Authorization: `Bearer ${process.env.HOT_UPDATER_ADMIN_TOKEN}` },
  }),
  plugins: [insights(), apiKeys()], // 必须镜像服务端插件
  updateStrategy: "appVersion",
});
```

> **注意**：CLI 的 `storage` 必须与服务端 `createHotUpdater({ storage })` 中某一项匹配，`plugins` 也必须列出服务端的插件。

## React Native 配置

在 Release 包做 OTA 测试前，务必用**可达的 HTTPS 端点**暴露服务端（本地 HTTP 只用于服务端/CLI 冒烟；不要假设 Release 二进制允许明文 HTTP）。

| 设置项          | 值                                                                    |
| --------------- | --------------------------------------------------------------------- |
| Client base URL | 你可达的 HTTPS 端点，以 `/hot-updater` 结尾                           |
| Client header   | `x-api-key`                                                           |
| Client API Key  | 上面 `api-key create` 输出的那个                                      |
| CLI/admin URL   | `http://localhost:3000/hot-updater/admin`，其 Bearer token 绝不进 App |

本地连通性检查：Android 模拟器用 `10.0.2.2` 访问宿主机，iOS 模拟器用 `localhost`；这只是路由差异，Release 包仍必须走 HTTPS。

## 未鉴权方案（可选）

如果你确实想让客户端路由公开：去掉 `apiKeys()`、设置 `clientAccess: "public"`。

```typescript
export const hotUpdater = createHotUpdater({
  database: kyselyAdapter({ db, provider: "sqlite" }),
  plugins: [insights()],
  clientAccess: "public",
  storage: s3Storage({/* ... */}),
});
```

同时要在 RN 的 `hot-updater.config.ts` 里也去掉 `apiKeys()`，并去掉 `x-api-key`；跳过 `api-key create`。**admin handler 仍然必须由框架鉴权**。

## 验证与部署

1. 验证 CLI 能连上受保护的 admin handler；
2. 用现有流程或 Docker / Vercel 配方部署，或复用你已有的 HTTPS 端点；
3. 在原生 Release 包上做一次 OTA 测试（含"改代码→重启后可见"）。

---

# 六、Expo 构建适配器（Expo Adapter）

> 原文：/docs/build-adapters/expo

## 安装

```bash
npm install @hot-updater/expo --save-dev
```

## 配置项

```typescript
interface ExpoAdapterConfig {
  outDir?: string; // 输出目录，默认 "dist"
  sourcemap?: boolean; // 是否生成 sourcemap，默认 false
  resetCache?: boolean; // 打包前是否重置 Metro 缓存，默认 true
}
```

## 用法

```typescript title="hot-updater.config.ts"
import { expo } from "@hot-updater/expo";
import { defineConfig } from "hot-updater";

export default defineConfig({
  build: expo({ sourcemap: false }),
  // ... 其它配置
});
```

## Expo 配置（config plugin）

`@hot-updater/expo` 同时提供 Expo config plugin，需要在 `app.json` 里注册：

```jsonc title="app.json"
{
  "expo": {
    "plugins": [["@hot-updater/expo", { "channel": "production" }]],
  },
}
```

| 选项            | 用途                                                   |
| --------------- | ------------------------------------------------------ |
| `channel`       | 原生更新通道，默认 `production`                        |
| `publicKeyPath` | 可选，签名公钥路径（相对 Expo 项目根）。启用签名时必需 |

启用签名时加 `publicKeyPath: "./keys/public-key.pem"`，要求 **≥2048 位 RSA SPKI PEM 公钥**。prebuild 只读这个公钥文件，把它嵌入两端原生工程，并纳入 fingerprint；不需要私钥或 KMS 凭据（签名器在 `hot-updater.config.ts` 里单独配）。

改完执行：

```bash
npx expo prebuild
```

## Expo DOM Components（`use dom`）

需要 Expo SDK 55+，并安装 Babel 插件：

```js title="babel.config.js"
module.exports = function (api) {
  api.cache(true);
  return {
    presets: ["babel-preset-expo"],
    plugins: ["@hot-updater/expo/babel-plugin"],
  };
};
```

安装更新后，插件会通过 `overrideUri` 让每个 DOM 组件指向更新里的副本；没有安装更新时用内置文件。组件本身无需改代码。

## 关键特性

- 使用 Expo 的 `expo export:embed`；
- 从 `app.json` 自动识别 Hermes；
- 支持 managed 与 bare Expo；
- 兼容 Expo prebuild；
- 根据 Expo 设置自动配置 bundler。

---

# 七、客户端初始化（init）

> 原文：/docs/react-native-api/init

## 用法

`HotUpdater.init` 在**模块顶层、React 组件与 effect 之外**调用一次，返回该 App 的 HotUpdater 实例；实例上有全部方法，请导出它。

```tsx title="src/hotUpdater.ts"
import { HotUpdater } from "@hot-updater/react-native";

export const hotUpdater = HotUpdater.init({
  baseURL: "<你的更新服务 URL>",
  requestHeaders: { "x-api-key": "<你的 API Key>" },
  onError: (error) => console.error("Hot Updater failed", error),
});
```

`init` **不会**发起检查。要用 `hotUpdater.wrap` 包根组件（挂载时检查），或在你的自定义流程里调 `hotUpdater.checkForUpdate()`。

```tsx title="App.tsx"
import { hotUpdater } from "./src/hotUpdater";

function App() {
  return null; /* 你的根组件 */
}

export default hotUpdater.wrap({ updateStrategy: "appVersion" })(App);
```

每次调用返回一个独立实例（各自的服务端配置与插件）；**原生更新状态与进度是全 App 共享**的。只需创建一个实例，放在独立模块顶层。

`baseURL` 指向 client handler 根路径，如 `https://example.com/hot-updater`。**绝不要把 admin Bearer token 打进 RN 应用。** 服务端启用 `apiKeys()` 时，只发 API Key（`x-api-key`，或插件配置的 `headerName`）。

要上报启动、下载、更新结果到 Insights，在 `plugins` 里加 `insights()`：

```tsx
import { HotUpdater, insights } from "@hot-updater/react-native";

export const hotUpdater = HotUpdater.init({
  baseURL: "<your-update-server-url>",
  requestHeaders: { "x-api-key": "<your-api-key>" },
  plugins: [insights()],
});
```

不加则不上报。`plugins` 接受任意客户端插件；**插件 id 必须唯一**，重复会抛错。

## 使用 init 返回的实例

实例上有全部方法（`wrap`、`checkForUpdate`、`reload` 等），以及各插件在自身 id 下的 API（`remoteConfig()` 加 `hotUpdater.remoteConfig`，`insights()` 加 `hotUpdater.insights`）。

```tsx
import { hotUpdater } from "./hotUpdater";

hotUpdater.insights.setUser({ userId: "user-123" });
const title = hotUpdater.remoteConfig.getString("welcome_message");
const channel = hotUpdater.getChannel();
```

插件的 API 只在 `init` 之后存在于实例上，且类型随 `plugins` 推导；**不要**把数组标注成 `HotUpdaterClientPlugin[]`（会丢类型）。插件名不能占用实例自带成员名（如 `reload`）。

`baseURL` 也可以在运行时解析（返回字符串或 Promise，每次检查与插件请求前调用）：

```tsx
export const hotUpdater = HotUpdater.init({
  baseURL: () => getUpdateServerURL(),
});
```

## 配置项参考

| 选项               | 类型                                          | 必填 | 说明                                             |
| ------------------ | --------------------------------------------- | ---- | ------------------------------------------------ |
| `baseURL`          | `string \| (() => string \| Promise<string>)` | 是   | client handler URL，或运行时函数                 |
| `plugins`          | `HotUpdaterClientPlugin[]`                    | 否   | 客户端插件（`insights()`、`remoteConfig()`）     |
| `requestHeaders`   | `Record<string, string>`                      | 否   | 检查与插件请求共用的 header                      |
| `requestTimeout`   | `number`                                      | 否   | 请求超时毫秒，默认 5000                          |
| `onNotifyAppReady` | `(result) => void`                            | 否   | 原生启动校验完成后的回调                         |
| `onError`          | `(error) => void`                             | 否   | 默认错误处理（原生启动上报、`wrap`、检查、插件） |

`baseURL` 是 RN 侧唯一的传输配置；GraphQL/RPC 等自定义后端必须通过适配器或代理暴露 Hot Updater 的 HTTP 协议。

每次更新检查，服务端返回后都会把 server、headers、timeout、update strategy 存到设备上——用于"首帧后崩溃"时原生侧静默复查。设备在第一次检查前不存任何东西，所以推迟 `init`（例如等用户同意隐私条款）也会推迟所有原生请求。

`hotUpdater.checkForUpdate({ onError })` 可覆盖该次检查的 `onError`。

若服务端有意使用未鉴权的 `clientAccess: "public"`，则不要带 `x-api-key`。

## 推荐流程

在独立模块（如 `src/hotUpdater.ts`）里 `init` 一次并导出；启动即检查就用 `hotUpdater.wrap` 包根组件，否则在需要的位置调 `hotUpdater.checkForUpdate`。不需要额外的 effect、就绪状态或 `onNotifyAppReady` 回调——只有当你需要观察原生启动结果时才用。

---

# 八、根组件包装（wrap）

> 原文：/docs/react-native-api/wrap

`hotUpdater.wrap` 在根组件挂载时检查更新：普通更新只暂存（下次启动生效），强制更新默认会 reload。

## 用法

```tsx title="App.tsx"
import { hotUpdater } from "./src/hotUpdater";

function App() {
  /* ... */
}

export default hotUpdater.wrap({ updateStrategy: "appVersion" })(App);
```

服务端、请求 header、插件、`onError` 都来自 `HotUpdater.init`；`wrap` 只负责更新流程。

普通更新会"准备并暂存"但**不重载**当前 RN 运行时，等到下次运行时启动（通常是下次冷启动）生效。`shouldForceUpdate: true` 的更新（包括服务端触发的"换包式回滚"）默认会准备后立即 reload；若当前会话不能中断，设 `reloadOnForceUpdate: false`。

要自己决定何时检查，就改用 `hotUpdater.checkForUpdate()`——**同一次启动只用其中一种**，避免检查两次。

## 配置项

| 选项                       | 类型                            | 必填 | 说明                                     |
| -------------------------- | ------------------------------- | ---- | ---------------------------------------- |
| `updateStrategy`           | `"appVersion" \| "fingerprint"` | 是   | 更新检测策略                             |
| `fallbackComponent`        | `React.FC<...>`                 | 否   | 检查与强制更新期间替代根组件的 UI        |
| `onProgress`               | `(progress: number) => void`    | 否   | 下载进度回调（0–1）                      |
| `reloadOnForceUpdate`      | `boolean`                       | 否   | 强制更新准备完成后是否 reload，默认 true |
| `onUpdateProcessCompleted` | `(response) => void`            | 否   | 更新流程完成回调                         |

流程中的错误交给 `HotUpdater.init` 的 `onError`。

### `fallbackComponent`

检查期间替代根组件：

- 强制更新：一直显示到下载完成，进度实时更新；
- 普通更新：只在检查期间显示。

不提供时，根组件立即渲染，下载在后台进行、不阻塞界面。

props：`progress`（0–1）、`status`（`CHECK_FOR_UPDATE` \| `UPDATING`）、`message`（服务端消息或 null）、`artifactType`（`"diff"` 或进度开始前的 null）、`details`（逐文件进度或 null）。进度字段与 `useHotUpdaterStore` 同形。

```tsx title="App.tsx"
export default hotUpdater.wrap({
  updateStrategy: "appVersion",
  fallbackComponent: ({ progress, status, message }) => (
    <View style={{ flex: 1, justifyContent: "center", alignItems: "center" }}>
      <Text>{status === "UPDATING" ? "正在更新..." : "正在检查更新..."}</Text>
      {message ? <Text>{message}</Text> : null}
      {progress > 0 ? <Text>{Math.round(progress * 100)}%</Text> : null}
    </View>
  ),
})(App);
```

### `reloadOnForceUpdate`

收到 `shouldForceUpdate: true` 时，`wrap` 在准备完选中转换后 reload；`false` 则保持当前运行时继续跑，暂存的更新在下次运行时启动或之后调用 `hotUpdater.reload()` 时生效。

该选项**只影响 `wrap`**；`updateBundle()` 自身永不 reload。

### `onUpdateProcessCompleted`

`wrap` 处理完更新时回调。普通更新在**开始**非阻塞下载后就会调用（不是下载完成时），不要拿它当"下载就绪"信号。

`UP_TO_DATE` 表示没有转换可做；检查失败也可能在调用 `init.onError` 后返回 `null`，所以该状态本身不能证明服务端可达或已是最新。

回调参数：`status`（`"ROLLBACK" \| "UPDATE" \| "UP_TO_DATE"`）、`shouldForceUpdate`、`id`（控制台 ID）、`message`。

```tsx
export default hotUpdater.wrap({
  updateStrategy: "appVersion",
  onUpdateProcessCompleted: ({ status, shouldForceUpdate, id, message }) =>
    console.log("更新流程结束:", status, shouldForceUpdate, id, message),
  onProgress: (progress) => console.log("下载进度:", progress),
})(App);
```

## 标志位行为

| 更新响应                   | 运行时行为                                                  | 如何产生                                      |
| -------------------------- | ----------------------------------------------------------- | --------------------------------------------- |
| `shouldForceUpdate: false` | 暂存所选包，不重载当前运行时；下次运行时启动生效            | 默认                                          |
| `shouldForceUpdate: true`  | `wrap` 准备后 reload（`reloadOnForceUpdate: false` 可延后） | `--force-update` 或控制台；换包式回滚也会返回 |

---

# 九、发布（Deploy）

> 原文：/docs/guides/deploy

## 发布一次更新

`deploy` 会为每个平台构建并上传更新文件，并发布其下发策略。每个平台会得到一个 **ID**，部署输出、控制台、`hotUpdater.getBundleId()` 都用这个 ID。

## 检查清单

1. 完成手动或 Agent 配置（含服务端与 client key）；
2. App 已用 `HotUpdater.init` 接好并实现更新流程，且完成原生集成；
3. 安装一个 Release 包（带预期的 channel 与兼容目标）。

第一次部署请先按「验证一次 OTA」在测试通道里验证。

## 选项

```
-p, --platform <platform>                    指定平台（ios | android）
-t, --target-app-version <targetAppVersion>  指定目标 app 版本（semver，如 1.0.0、1.x.x）
-d, --disabled                               创建但禁用（默认 false）
-f, --force-update                           强制更新（默认 false）
-o, --bundle-output-path <path>              产物输出目录
-r, --rollout <percentage>                   灰度百分比 0-100（默认 100）
-i, --interactive                            交互模式（默认 false）
-c, --channel <channel>                      发布通道（默认 "production"）
-m, --message <message>                      发布说明（缺省用最新 git commit message）
-h, --help                                   帮助
```

## 用法

### 双平台分别为之

```bash
npx hot-updater deploy -p ios -o .hot-updater/output/deploy/ios &&
  npx hot-updater deploy -p android -o .hot-updater/output/deploy/android
```

每条命令独立提交：若 Android 失败，已成功的 iOS 仍处于已发布状态。两个平台应保持一致时，请把 channel、rollout 等选项写成一样。

**省略 `-p`** 则在一条命令里部署两个平台：各自构建上传后，在**同一个数据库事务**里提交，因此任一失败则两个都不发布。该模式要求两者共享同一套 `database` 与 `storage`（配置对象形式；若导出函数，请在函数外构造适配器并复用），否则会直接报错停止。

### 部署结果

单平台部署在数据库提交成功后会打印公开 Bundle ID：

```text
Deployment successful
    ID: 01a0586e-a286-7a74-a959-6d2c770b8793
```

记下每个平台的 ID，可用于 `bundle show/update/disable/delete/promote`。

### Bundle 差分

新部署会上传 manifest 与逐文件产物；运行时会复用当前 OTA 或内置 App 中匹配的文件，只下载其余部分，**无需任何开关**。

Hermes 二进制补丁默认开启（`patch.enabled: true`）。部署会尝试生成兼容的 `bsdiff` 补丁；生成是"尽力而为"，跳过补丁不会让部署失败（完整 Hermes 文件仍在）。

### 交互模式

```bash
npx hot-updater deploy -i
```

### CI/CD

用 `-p` 把每个 CI 作业限定在单一平台；两平台都要发时用上面的显式顺序。

### 强制更新

```bash
npx hot-updater deploy -p android -f
```

`-f` 只设置 Bundle 的下发行为，不改写产物。被强制过的 Bundle 会一直对跳过它的设备保持"必需"；设备从更旧包直接跳到更新的**非强制**包时，只要它的分桶当年对那个强制包有资格，仍会收到 `shouldForceUpdate: true`。

### 通道

```bash
npx hot-updater deploy -p android -c "production"
```

### 灰度

```bash
npx hot-updater deploy -p android -r 25
```

- `1`–`99`：逐步放量；`100`：全量；`0`：只创建 Bundle，暂不对数字分桶放出（之后可编辑）。
- 内部把百分比映射到 `1..1000` 个数字分桶（`-r 25` = 1000 中的 250 个）；分桶选择以 Bundle ID 为种子，**策略变化不会重新洗牌**。
- 省略 `-r` 默认 100，立即对所有数字分桶与有效自定义分桶生效。

### 说明

```bash
npx hot-updater deploy -p android -m "修复课表跨周显示"
```

## 强制更新标志的差别

| 更新类型 | 自定义流程里的应用方式                                  | 如何启用                  |
| -------- | ------------------------------------------------------- | ------------------------- |
| 默认     | 下载后在合适时机重载，或下次启动应用                    | 默认                      |
| 强制更新 | 读 `shouldForceUpdate: true`，下载成功后自行选点 reload | `--force-update` 或控制台 |

即：**服务端标志只是信号**，真正何时重启由你的代码控制。

---

# 十、灰度与分桶（Rollout & Cohorts）

> 原文：/docs/guides/rollout-cohorts（示例中的截图与重复段落已合并）

## 概述

Hot Updater 用"分桶（cohort）"决定某台设备是否有资格拿到某个 Bundle。被选中的 Bundle 指向一份不可变产物；设备还必须匹配 platform、channel 与兼容目标。前向更新时，选择**最新的、有资格的、已启用的** Bundle。

- 每次安装都会持久化一个 `1..1000` 的数字分桶；
- `npx hot-updater deploy -r <百分比>` 把 `1..100` 映射到这些数字分桶；
- 省略 `-r` 即为 100，全量；
- `-r 0` 也合法：只创建 Bundle，暂不对数字分桶放出；
- 自定义分桶（如 `qa`、`dogfood`、`vip-testers`）可直接在设备上指定。

> **提示**：低于 100% 时，百分比灰度只作用于数字分桶；自定义分桶（如 `qa`）必须在 `Target Cohorts` 里显式列出。100% 灰度会包含所有有效自定义分桶（即使 `Target Cohorts` 为空）。命名分桶**不能**让测试机与后续全量 Bundle 隔离。

## 带灰度地部署

```bash
npx hot-updater deploy -p ios -r 10
```

记下 Bundle ID，验证后扩大同一个 Bundle 的灰度：

```bash
npx hot-updater bundle update <id> --rollout-cohort-count 250 -y
npx hot-updater bundle update <id> --rollout-cohort-count 1000 -y
```

每次 `deploy` 都会产生新 Bundle 与新灰度种子；要**扩大**既有灰度请用 `bundle update`，这样分桶顺序不变。

- `-r 10`：1000 个数字分桶中的 100 个；
- `-r 25`：250 个；
- `-r 100` 或省略：全量受众。

分桶选择基于稳定的更新 ID 做哈希，所以把某个 Bundle 从 10% 提到 25% 是**扩展**其受众，而不是把所有人重新洗牌。promote 出来的 Bundle 是新 ID、新灰度种子（字节复用）。

## 场景一：数字灰度流程

假设 `hotUpdater.getCohort()` 返回 `411`。

### 在设备上看当前分桶

```tsx
import { Text } from "react-native";
import { hotUpdater } from "./hotUpdater";

export function CohortStatus() {
  return <Text>hotUpdater.getCohort(): {hotUpdater.getCohort()}</Text>;
}
```

### 预览被选中的数字分桶

部署一个 50% 的 Bundle：

```bash
npx hot-updater deploy -p ios -r 50
```

在控制台打开该 Bundle 点 `Preview Cohorts`，即可看到这次灰度实际覆盖哪些数字分桶（`50%` = 1000 中选 500 个，且是**按 ID 稳定打乱**的集合，不是 `1..500`）。

| 检查         | 示例                | 结论                          |
| ------------ | ------------------- | ----------------------------- |
| 设备分桶     | `getCohort() = 411` | 该设备属于 411                |
| 灰度比例     | `50.0%`             | 覆盖 1000 中的 500 个数字分桶 |
| 不在预览列表 | `410` 未被选中      | 410 的设备拿不到这个 Bundle   |
| 在预览列表   | `411` 被选中        | 411 的设备能拿到              |

## 场景二：手动覆盖分桶 + Target Cohorts

当你想让固定的测试小组在整个灰度期间都能拿到 Bundle 时使用。

### 设置设备分桶

```tsx
hotUpdater.setCohort("qa"); // 放进命名测试组
hotUpdater.setCohort("411"); // 表现得像数字分桶 411
```

> **警告**：若之后要恢复原分桶，请在 `setCohort()` 之前先 `getCohort()` 读出来保存。

### 在控制台定向分桶

想同时保留数字灰度与固定测试组，把它们放在同一个 Bundle 上：

1. `deploy -r 0`，记下 ID；
2. 在 `Target Cohorts` 里加 `qa`；
3. QA 验证后，把**同一个** Bundle 提到 `50%`。

命令行等价写法：

```bash
npx hot-updater bundle update <id> --target-cohorts qa -y
npx hot-updater bundle update <id> --rollout-cohort-count 500 -y   # = 50%
```

> **提示**：`Rollout Percentage` 与 `Target Cohorts` 是**叠加**关系——数字灰度照常作用于被选中的数字分桶，`Target Cohorts` 额外把 `qa`、`411` 这类分桶加进来。

### 手动覆盖流程小结

1. 在测试机上 `getCohort()` 读出当前分桶；
2. `setCohort("qa")` 改成测试组（或改成 `411` 跟随数字灰度）；
3. `deploy -r 0`，记 ID，并设 `Target Cohorts = qa`，让只有 QA 设备先拿到；
4. QA 确认后，把同一 Bundle 提到 50% 并保留 `qa`；
5. 数字灰度命中的设备与 `qa` 设备都持续拿这个 Bundle。

## 相关 API

`hotUpdater.getCohort()`、`hotUpdater.setCohort()`、Deploy、Console。

---

# 十一、Bundle 差分（Bundle Diffing）

> 原文：/docs/guides/bundle-diffing

## 是什么

Bundle 差分复用设备上**已经安装的文件**，以减少下次 OTA 需要下载的数据量。一个 OTA Bundle 本质是一个"文件目录"。

```txt
第一次 OTA：
  内置未变文件
  + 下载变更文件
  -> 安装 OTA Bundle

后续 OTA：
  本地未变文件
  + 下载变更文件
  + 可选 Hermes 补丁
  -> 下一个 OTA Bundle
```

下载什么取决于变了什么：

| 场景                         | 设备下载内容                                        |
| ---------------------------- | --------------------------------------------------- |
| 原生安装后的第一次 OTA       | 复用匹配的内置文件，下载其余部分                    |
| 后续 OTA，文件未变           | 不下载，本地复制                                    |
| 后续 OTA，普通资源变了       | 下载完整的新资源文件                                |
| 后续 OTA，Hermes bundle 变了 | 有 `.bsdiff` 补丁则下补丁，否则下完整新 Hermes 文件 |

例如 10MB 的 Hermes 文件，字节级改动很小时可能只需下载 600KB 的补丁。若改动很大、补丁反而更大，服务端会**不下发补丁**，客户端下载完整文件。

**你不需要改更新检查代码或 deploy 命令**：只要运行时是"支持差分"的 Hot Updater 版本，新部署自动带差分所需数据。

### 两层优化

1. 本地已存在的文件可以直接复制进下一个 OTA Bundle（普通资源与 Hermes 文件都适用）；
2. 若 Hermes bundle 变了且存在匹配的 `.bsdiff` 补丁，则下补丁而不是完整文件。

| 文件类型           | 未变         | 变了                                    |
| ------------------ | ------------ | --------------------------------------- |
| 普通资源           | 复制本地文件 | 下载完整新资源                          |
| Hermes bundle 文件 | 复制本地文件 | 应用 `.bsdiff` 补丁，失败则回退完整文件 |

普通资源（图片、字体等）**不做**二进制补丁；只有 Hermes bundle 享受额外的 `.bsdiff` 优化。

### 服务端如何描述一次更新

artifact 端点返回目标 manifest，并可附带"从当前 OTA 包到目标"的 Hermes 补丁；只有补丁严格更小时才附带。

manifest 里的 `downloadByteSize` 描述设备**实际下载的那份表示**（例如 Brotli 资源是压缩后大小，不是安装后的原始大小）。可选的 `downloadFileHash` 是这些**实际下发字节**的 SHA-256；原有的 `fileHash` 仍用于标识与校验**逻辑上的安装文件**。原始资源只用 `fileHash`。客户端总是先拿到原始描述符，所以补丁缺失/损坏/不适用时会回退完整文件。

## 怎么用

不需要特殊命令：

```bash
npx hot-updater deploy -p ios
npx hot-updater deploy -p android
```

只要 App 的原生包是用"支持差分"的 Hot Updater 版本构建的即可。Hermes 补丁默认开启，如需覆盖：

```ts title="hot-updater.config.ts (片段)"
export default defineConfig({
  patch: {
    enabled: true,
    maxBaseBundles: 3,
  },
});
```

| 选项                   | 默认   | 含义                                       |
| ---------------------- | ------ | ------------------------------------------ |
| `patch.enabled`        | `true` | 为变更的 Hermes bundle 生成 `.bsdiff` 补丁 |
| `patch.maxBaseBundles` | `3`    | 最多用多少个历史兼容 OTA 包作为补丁基线    |

### 二进制补丁

- 部署时在"旧 Hermes"与"新 Hermes"之间生成 `.bsdiff`；
- 运行时下载补丁，用 `bspatch` 算法应用到已安装的 Hermes 文件上；
- 结果就是新的 Hermes 文件，无需下载完整文件。

`maxBaseBundles` 决定用多少个历史 OTA 作为基线。例如部署 `OTA C` 且 `maxBaseBundles: 2`，可以生成 `OTA B→C` 与 `OTA A→C` 两个补丁：在 A 或 B 上的设备都能下小补丁；在更老 OTA 上的设备则下完整文件。

注意：

- 默认 3；
- 兼容基线是**同 channel、同 platform** 下、被更旧"启用中" Bundle 使用的产物；
- 还要求 fingerprint 相同，或（`appVersion` 策略下）目标版本范围有重叠；
- 值越大覆盖的历史版本越多；每个选中的基线最多生成一个补丁，所以耗时与存储随基线数线性增长（不是指数）；
- 补丁生成失败不影响正常发布。

## 工作原理

### 为已存在的产物补生成补丁

从控制台 Advanced diagnostics 或 `bundle show <public-id> --json` 的 `bundle_id` 拿到 **Artifact ID**：

```bash
npx hot-updater patch -p ios --artifact-id <目标产物ID> --base-artifact-id <基线产物ID>
```

目标 = 更新的产物；基线 = 目标设备当前安装的那个 OTA 产物。**不要**把 deploy/promote 的公开 Bundle ID 当 Artifact ID 用。两个产物都必须在同一 manifest 路径下有可读 manifest，且 Hermes 确有变化，否则无法生成补丁。

### 部署期间

- 上传 manifest 与逐文件产物；
- 记录 manifest 与资源的存储元数据；
- 生成 `bundle.tar.br` 并记录其 hash 与大小；
- 为变更的 Hermes 生成 `.bsdiff`（若开启）。

### 第一次 OTA

此时设备上没有旧 OTA 包：Hot Updater 拿每个 manifest 路径去比对**内置包**里的文件、校验 hash，匹配的复制进 staging，其余单独下载（或按成本比较改用归档）。Hermes 补丁从第二次 OTA 才会用上。

### 后续 OTA

1. 读取新 manifest；
2. 已在当前 OTA 包里的文件本地复制；
3. 新增/变更的文件下载；
4. Hermes：先看有没有匹配当前已安装 OTA 包的 `.bsdiff`；
5. 匹配则下补丁、应用，得到新 Hermes 文件。

### 逐文件 or 归档（archive）

部署时会把符合条件的单文件用 Brotli 压缩，并额外生成包含全部目标文件的 `bundle.tar.br`。manifest 记录每个文件的安装 hash、压缩文件的下载 hash 与大小，以及归档的 hash 与大小。压缩与归档**没有开关**，且不支持 ZIP / `tar.gz`。

剩余待下载文件 ≥ 2 时，客户端会比较"归档字节数"与"逐文件传输字节数（含补丁）"。若所有目标文件都要下载且没有补丁可用，还允许归档的 TAR 头与填充开销（这样压缩率差的全量包也能省掉大量请求）；否则归档必须更小。缺失/非法的大小信息会保留逐文件路线。

两条路线校验同一批文件与 hash。归档失败时，客户端丢弃解包结果、按逐文件计划重试一次（可能多传一些字节）。

### 校验与回退

使用补丁后的 Hermes 前会校验：基线文件 hash、补丁文件 hash、最终输出 hash。任一不符或补丁无法应用，就下载并校验完整的 Hermes 文件。

### 查看下载了哪些文件

用 `useHotUpdaterStore` 看进度：`progress` 是总进度；manifest 更新时 `artifactType: "diff"`，`details.files` 描述下载条目；`completedFilesCount` / `totalFilesCount` 计的是**下载条目数**（不是变更文件数或安装文件数）。

```tsx
import { Text, View } from "react-native";
import { useHotUpdaterStore } from "@hot-updater/react-native";

function UpdateDownloadProgress() {
  const { artifactType, details, progress } = useHotUpdaterStore();
  const files = artifactType === "diff" ? (details?.files ?? []) : [];

  return (
    <View>
      <Text>总进度：{Math.round(progress * 100)}%</Text>
      {artifactType === "diff" && details ? (
        <View>
          <Text>
            下载条目：{details.completedFilesCount}/{details.totalFilesCount}
          </Text>
          {files.map((file) => (
            <View key={file.path}>
              <Text>{file.path}</Text>
              <Text>
                {file.status} · {Math.round(file.progress * 100)}%
              </Text>
              {file.downloadPath !== file.path ? (
                <Text>实际下载产物：{file.downloadPath}</Text>
              ) : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}
```

逐文件下载时，`path` 是 OTA 包内的最终路径，`downloadPath` 是实际传输的产物（如 `.bsdiff` 补丁），两者可能不同。走归档时，`details.files` 只有一条：`path` 与 `downloadPath` 都是 `bundle.tar.br`，`totalFilesCount` 为 1——它代表传输用的归档，而不是安装包内的某个文件。

## 签名

差分不依赖签名，但推荐启用。启用后，manifest 与 manifest 资源会在安装前校验。

---

# 十二、API Key 鉴权（自建服务端）

> 原文：/docs/custom/api-key-authentication

## 保护客户端路由

`apiKeys()` 是服务端插件，用来保护自建服务端的客户端路由：它把每个 key 的 SHA-256 摘要与非敏感元数据存进 `api_keys` 表，并作为服务端客户端路由的访问策略。它由 `@hot-updater/plugin-api-keys` 提供、经 `@hot-updater/server/plugins` 再导出，无需额外安装。

```ts title="src/hotUpdater.ts (片段)"
import { createHotUpdater } from "@hot-updater/server";
import { apiKeys } from "@hot-updater/server/plugins";

export const hotUpdater = createHotUpdater({
  database,
  storage,
  plugins: [apiKeys()],
});
```

启用后，Release Catalog 读取、产物解析、Insights 摄取（`POST /events`）以及其他插件的客户端路由都要求 `x-api-key` 里带有效 key。`/version` 保持公开；设备下载产物走存储适配器返回的 URL（如预签名 URL）。**API Key 不授予 Insights 查询、admin 路由或 API Key 管理权限。**

`apiKeys()` 就是服务端的客户端鉴权方式，因此配置里不要再设 `clientAccess`——两者同时设置会类型检查失败并在启动时抛 `HotUpdaterConfigError`。

## 术语

| 层面                       | 规范名称                              |
| -------------------------- | ------------------------------------- |
| 面向用户的凭据             | API key                               |
| 服务端插件与其 API         | `apiKeys()`、`hotUpdater.api.apiKeys` |
| CLI 命名空间               | `hot-updater api-key`                 |
| 默认 HTTP 请求头           | `x-api-key`                           |
| 托管方案 init 用的环境变量 | `HOT_UPDATER_API_KEY`                 |

## 换一个 header

```ts title="src/hotUpdater.ts (片段)"
plugins: [apiKeys({ headerName: "x-hot-updater-key" })],
```

可缓存的客户端响应（如 Release Catalog）会把该 header 加入 `Vary`，让共享缓存按凭据分区。

## 引导（bootstrap）一个自建客户端

先应用所选适配器的 schema（启用 `apiKeys()` 的服务端会包含 `api_keys` 表）。Kysely/MongoDB 由 `hot-updater db migrate` 建表；Drizzle/Prisma 先用各自工具应用 schema，再跑 `hot-updater db migrate` 写入 settings 行。然后用**同一份服务端配置**创建 key：

```bash
npx hot-updater api-key create --name "Mobile app" src/hotUpdater.ts
```

该命令加载文件里的 `hotUpdater` 导出、通过其 `apiKeys()` 插件创建 key；若 `plugins` 里没有 `apiKeys()` 会报错退出。**明文只打印一次**，请存到构建期配置、不要提交仓库，并用 `x-api-key` 发送。服务端的 `.env.hotupdater` 不会自动注入 App。数据库里只有 SHA-256 摘要与非敏感元数据（前缀、名称、创建时间、吊销时间）。

```ts title="src/hotUpdater.ts (RN App)"
export const hotUpdater = HotUpdater.init({
  baseURL: "https://example.com/hot-updater",
  requestHeaders: { "x-api-key": "<api-key create 打印的 key>" },
});
```

## 配置自建缓存（CDN/反代）

要显式配置 CDN 或反向代理缓存客户端 Release Catalog 的 GET 命中：

- **按 API Key 分区**：缓存键要包含服务端 host、完整 catalog 路径、配置的 key header（默认 `x-api-key`）与 `Accept-Encoding`；遵守 `Vary`，或显式把这些值写进缓存键。API Key 必须转发到源站。缺失或不同 key 的请求**绝不能**复用别人的缓存。
- **共享 TTL 要短**：遵守服务端的 `Cache-Control: public, max-age=0, s-maxage=5`，或 CDN 读取的 `CDN-Cache-Control: public, max-age=5, stale-while-revalidate=5, stale-if-error=0`。不要延长 5 秒共享 TTL 与 5 秒 stale 窗口。已吊销的 key 在该条目过期前仍可能拿到缓存（`Cache-Control` 下最多 5 秒，`CDN-Cache-Control` 下最多 10 秒）。
- **绝不缓存鉴权失败**：`401`、`403` 等错误响应保持 `Cache-Control: private, no-store`。唯一可缓存的 `404` 是"该范围尚无 catalog"，会带 `x-hot-updater-catalog: none`，携带 catalog 的缓存头且不含任何受保护内容（CloudFront 的错误缓存最小 TTL 默认 10 秒）。产物解析响应与 Insights 写入**不要缓存**。

## 管理 API Key

```bash
npx hot-updater api-key list src/hotUpdater.ts
npx hot-updater api-key revoke <api-key-id> src/hotUpdater.ts
```

`list` 支持 `--json`；`revoke` 默认要求确认（`-y` 跳过）。

路径可省略：CLI 会用 `hot-updater.config.ts` 里的 `database`/`plugins`（若配置了 `database`），否则用 `src/hotUpdater.ts` 或 `src/db.ts`。配置里的 `plugins` 必须列出 `apiKeys()`。这些命令需要服务端的数据库适配器——若 `database: standaloneRepository(...)`，CLI 只能走 admin API，而 admin 没有 key 管理路由，所以要在服务端工程里用创建 `hotUpdater` 的文件路径来执行。

控制台在配置 `plugins` 含 `apiKeys()` 时也通过同一插件管理 key。进程内 API：

```ts
const { apiKey, record } = await hotUpdater.api.apiKeys.create({ name: "Mobile app" });
const records = await hotUpdater.api.apiKeys.list();
await hotUpdater.api.apiKeys.revoke({ id: record.id });
```

`create` 只返回一次明文；`list`/`revoke` 只返回元数据。`register` 幂等登记已知明文 key，`provision` 复用已保存的 key 或新建。该插件**不会**给 client/admin handler 增加 key 管理路由。

## 轮换 API Key

先建替换 key → 客户端带替换 key 发版 → 验证灰度 → 再吊销旧 key。吊销在源站立即生效，但共享缓存可能在其短 TTL 内仍保留已鉴权响应。

## 安全边界

移动端二进制里嵌入的 API Key **可以被提取**。请把它当作"OTA 读取与 Insights 写入的滥用控制边界"，而**不是**管理凭据。`handlers.admin`、控制台访问、API Key 管理都必须用你的应用/框架鉴权保护。

缺失、格式错误、未知、已吊销的 key 一律返回 `401`；凭据查询时数据库故障返回 `503` 且**不会**降级为公开访问。

`apiKeys()` 保护的是 `handlers.client`（更新检查、Insights 摄取、插件客户端路由）；Insights 的查询在 `handlers.admin`。它**不**为 admin handler 提供鉴权。

## 未鉴权方案

若确实要让客户端路由公开：去掉 `apiKeys()`、设 `clientAccess: "public"`、RN 侧去掉 `x-api-key`。admin handler 的鉴权仍是独立且必需的框架边界。

---

# 十三、未翻译页面清单（可继续补充）

以下页面同样有内容，本文件暂未翻译，需要可再出一份"下篇"：

| 主题                                   | 页面                                                                                                         |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| 验证一次 OTA（含回滚演练）             | /docs/get-started/test-ota                                                                                   |
| 安装包清单（版本要求）                 | /docs/get-started/installation                                                                               |
| 连接你的 App（原生集成）               | /docs/get-started/app-setup                                                                                  |
| 控制更新时机（自定义流程）             | /docs/guides/custom-update                                                                                   |
| 默认 Channel / 运行时切通道            | /docs/guides/channel-management、/docs/guides/runtime-channel-switch                                         |
| 更新策略：appVersion / fingerprint     | /docs/guides/update-strategies/app-version、fingerprint                                                      |
| Bundle 签名（本地 PEM / KMS / 远程）   | /docs/guides/bundle-signing、/docs/guides/signing/*                                                          |
| 控制台（本地与部署）                   | /docs/guides/console、/docs/guides/console-deployment                                                        |
| Insights                               | /docs/guides/insights                                                                                        |
| Doctor（自检）                         | /docs/guides/doctor                                                                                          |
| 存储清理                               | /docs/guides/storage-cleanup                                                                                 |
| 安全策略                               | /docs/policy/security                                                                                        |
| 插件系统与自定义适配器                 | /docs/concepts/plugin-system、/docs/storage-adapters/custom-storage、/docs/database-adapters/custom-database |
| 框架配方（Hono/Express/Elysia 全文）   | /docs/custom/frameworks/*                                                                                    |
| 适配器细节（S3/R2/Supabase/Firebase…） | /docs/storage-adapters/_、/docs/database-adapters/_                                                          |
| 托管预设（Cloudflare/Supabase/AWS…）   | /docs/managed/*                                                                                              |
| 从 CodePush 迁移                       | /docs/guides/upgrade-to-v1（v0→v1）、Pushy FAQ 中的迁移步骤                                                  |
