# hot-updater 官方文档中文翻译（实战篇）

> 原文：<https://hot-updater.dev/docs>（2026-10 抓取，v1.0）
> 承接《hot-updater文档中文翻译-核心篇.md》。本篇覆盖"接入 → 验证 → 发版 → 安全"这条落地链路。
> 说明：逐节翻译，代码块保留原样；原生模板里与 RN 脚手架完全一致的部分只保留**关键 diff**并注明。

---

# 一、连接你的 App（Connect your app）

> 原文：/docs/get-started/app-setup

## 动手之前

本页用于「已完成服务端配置或已接入既有服务器」之后。你手上需要：已安装的依赖包、**已部署的更新服务 base URL**、以及（若启用鉴权）已注册的 **client API Key**。

## 配置更新客户端

用 `HotUpdater.init()` + 自定义更新流程，让 App 自己决定何时检查、下载、重启。初始化只**配置**客户端并处理原生启动校验，**不**发起检查。

`init` 只在**模块顶层、React 组件之外**调用一次；它返回该 App 的 HotUpdater 实例，请导出并在需要处 import。

```tsx title="src/hotUpdater.ts"
import { HotUpdater } from "@hot-updater/react-native";
import { Alert } from "react-native";

export function reportUpdateError(error: unknown) {
  console.error("Hot Updater:", error);
  Alert.alert("更新失败", "请稍后重试。");
}

export const hotUpdater = HotUpdater.init({
  baseURL: "https://your-update-server-url",
  requestHeaders: { "x-api-key": "<your-registered-client-api-key>" },
  onError: reportUpdateError,
});
```

下面这个示例只有一个按钮「检查并应用更新」：点击后检查 → 下载 → 下载成功后重启。

```tsx title="App.tsx"
import { useState } from "react";
import { Button, Text, View } from "react-native";
import { hotUpdater, reportUpdateError } from "./src/hotUpdater";

export default function App() {
  const [isUpdating, setIsUpdating] = useState(false);

  async function applyUpdate() {
    setIsUpdating(true);
    try {
      const update = await hotUpdater.checkForUpdate({ updateStrategy: "appVersion" });
      if (!update) return;

      const downloaded = await update.updateBundle();
      if (!downloaded) throw new Error("无法准备更新");

      await hotUpdater.reload();
    } catch (error) {
      reportUpdateError(error);
    } finally {
      setIsUpdating(false);
    }
  }

  return (
    <View>
      <Text>OTA baseline</Text>
      <Text>Update ID: {hotUpdater.getBundleId()}</Text>
      <Button
        title={isUpdating ? "更新中…" : "检查并应用更新"}
        disabled={isUpdating}
        onPress={() => void applyUpdate()}
      />
    </View>
  );
}
```

要点：

- 组件正常导出即可，**不需要** effect、就绪标志或 `onNotifyAppReady` 回调；
- 每次 `init` 都创建一个带独立插件的实例，所以只保留 `src/hotUpdater.ts` 里那一次调用；
- `init` 的 `onError` 负责生命周期与检查类错误；按钮里的 `try/catch` 负责被拒绝的操作（下载、重启失败）；
- **`checkForUpdate` 返回 `null` 就终止流程**——它可能是"没有可用更新"，也可能是"错误已上报"，不能据此显示"已是最新"；
- 这个按钮是"立即应用"，所以普通更新与强制更新都会重启。若要后台下载/延后重启，见「控制更新时机」；若要启动时检查（带可选加载页），用 `hotUpdater.wrap` 包根组件。

### 给原生包与 OTA 包都提供配置值

`.env.hotupdater` 只用于**本地 CLI/服务商**访问，**不会自动注入 App**。请把服务端 URL 与 client key 接到项目的构建期配置，并确认原生构建与 OTA 打包（含 CI/EAS）都能拿到。

Expo 的写法（用公开变量，并做存在性校验）：

```ts title="src/hotUpdater.ts"
const baseURL = process.env.EXPO_PUBLIC_HOT_UPDATER_BASE_URL;
const clientApiKey = process.env.EXPO_PUBLIC_HOT_UPDATER_API_KEY;

if (!baseURL || !clientApiKey) {
  throw new Error("缺少 Hot Updater URL 或 client API Key");
}

export const hotUpdater = HotUpdater.init({
  baseURL,
  requestHeaders: { "x-api-key": clientApiKey },
  onError: reportUpdateError,
});
```

> **重要**：若你的内联机制会读取 env 文件，请单独给它一个**只含 URL 与 client key** 的文件。`.env.hotupdater` 里是 CLI 用的服务商凭据（例如 Supabase service-role key），**绝不能**打到 App 里。

## 构建配置

在 `hot-updater.config.ts` 的 `build` 字段里选择构建适配器：

- **Bare（RN CLI）**：`build: bare({ enableHermes: true })`，无需额外 Babel 插件；
- **Rock**：`build: rock()`；
- **Expo**：`build: expo()`，并在 `app.json` 里注册 config plugin：

```jsonc title="app.json"
{
  "expo": {
    "plugins": [["@hot-updater/expo", { "channel": "ota-test" }]],
  },
}
```

改完执行 `npx expo prebuild`。**Expo 项目由 config plugin 自动生成下一节的原生配置，无需手改原生文件。**

## 原生代码改动

> 若用 Expo + 上述插件，prebuild 会自动完成本节；以下为 bare 项目需要手动改的**关键点**（原文给了 RN 0.82+ / 0.82 以下 Kotlin、Java、Swift、ObjC 四套完整模板，这里提炼 diff）。

**Android（Kotlin，RN 0.82+）**：在 `MainApplication.kt` 的 ReactHost 里指定 release 包的 JS 路径：

```kt
jsBundleFilePath = if (BuildConfig.DEBUG) {
  null
} else {
  HotUpdater.getJSBundleFile(applicationContext)   // ← 新增
},
```

**iOS（Swift）**：在 `AppDelegate.swift` 的 `bundleURL()` 里替换 release 分支：

```swift
#else
HotUpdater.bundleURL()   // ← 替换掉 Bundle.main.url(forResource: "main", withExtension: "jsbundle")
#endif
```

> RN 0.88+ 模板把 React 宿主移到了 `SceneDelegate.swift`，改那里；XCFramework/AAR 形态的混编项目请看 Brownfield 文档。

## 选择原生测试通道

第一次 Release 测试建议用独立通道（如 `ota-test`），避免既有更新覆盖你的起始界面。Expo 上面已配好；bare 项目在原生文件存在后执行：

```bash
npx hot-updater channel set ota-test
```

**改动内嵌的默认通道必须重新打原生包。**

## 准备签名与兼容目标

- 若启用 [Bundle 签名](#五bundle-签名bundle-signing)：在打包前把匹配的**公钥**嵌进去。签名是**按需开启**，只配置服务端不会自动启用。
- `appVersion` 策略：记录 OTA 要瞄准的原生版本号；
- `fingerprint` 策略：在原生构建前执行 `fingerprint create` 并提交 `fingerprint.json`（会被嵌进原生包）。

## 验证集成

```bash
npx hot-updater doctor --json --server-base-url https://your-update-server-url
```

doctor 只检查配置与服务端版本，**不能证明 OTA 真能下发**——那要靠「验证一次 OTA」。

---

# 二、控制更新时机（Control update timing）

> 原文：/docs/guides/custom-update

## 概述

在模块作用域配置 Hot Updater，然后由 App 决定何时检查、下载、重启：可以登录后检查、回前台检查、或按钮触发。

> 若要在根组件挂载时检查（带可选加载页），用 `hotUpdater.wrap`；**同一次启动只用两者之一**。

## 初始化并在需要时执行

```ts title="updates.ts"
import { HotUpdater } from "@hot-updater/react-native";

function reportUpdateError(error: unknown) {
  console.error("Hot Updater:", error);
}

export const hotUpdater = HotUpdater.init({
  baseURL: "https://your-update-server-url",
  requestHeaders: { "x-api-key": "<your-client-api-key>" },
  onError: reportUpdateError,
});

export async function runUpdateFlow() {
  try {
    const update = await hotUpdater.checkForUpdate({ updateStrategy: "appVersion" });
    if (!update) return;

    const downloaded = await update.updateBundle();
    if (!downloaded) throw new Error("无法准备更新");

    if (update.shouldForceUpdate) {
      await hotUpdater.reload();
    }
  } catch (error) {
    reportUpdateError(error);
  }
}
```

`update.updateBundle()` 会解析产物并保留选中的转换（含回滚）；普通更新在**下次 App 启动**生效，强制更新立即重启。

## 让用户确认后再重启

把自动 reload 换成自己的重启提示（只在 `updateBundle()` 返回 `true` 后弹出）：

```ts title="updates.ts"
async function restartToApply() {
  try {
    await hotUpdater.reload();
  } catch (error) {
    reportUpdateError(error);
  }
}
```

`shouldForceUpdate` 只是"这个更新是必需的"信号，**重启时机由你的流程负责**——因此你的 UI 必须自己落实"必需更新"的策略。

## 显示下载进度

用 SDK 的 store 渲染进度，不要自己再维护一份组件状态：

```tsx title="UpdateProgress.tsx"
import { useHotUpdaterStore } from "@hot-updater/react-native";
import { Text } from "react-native";

export function UpdateProgress() {
  const progress = useHotUpdaterStore((state) => state.progress);
  return <Text>下载中：{Math.round(progress * 100)}%</Text>;
}
```

其他状态字段见 `useHotUpdaterStore`；React 之外用 `addListener`。

## 错误处理

- `init.onError`：生命周期、插件、检查类错误的统一上报口；
- `try/catch`：被拒绝的操作（下载、重启）；
- `updateBundle()` 返回 `false` 表示"没准备好"，此时保持当前 App 继续运行并上报失败；
- 捕获值不保证是 `Error`，共享上报函数请接受 `unknown`，只记录/更新 UI，**不要**再抛。

## 切到别的通道

Beta 试用或通道选择器见「运行时切换通道」；切换会在选中更新应用后持久化，`resetChannel()` 可回到原生内嵌通道。

---

# 三、默认通道配置（Default Channel Setup）

> 原文：/docs/guides/channel-management

## 概述

默认通道是**构建期嵌进原生包**的发布通道。

- 未指定时是 `production`；
- 它决定 App 默认去哪里检查更新；
- **改默认通道必须重新打原生包**。

通道名大小写敏感（`production` 与 `Production` 是两个通道）。服务端把每个通道存成一条带不透明 ID 的行；App 配置与部署命令里用**名字**。设置原生默认通道**不会**创建/删除服务端行——自建服务端通过 admin handler 管理这些行。

> 想不重新打包就把某台设备临时挪到别的通道，见「运行时切换通道」。

## 1. 在原生配置里指定通道

**bare 项目**：

```bash
npx hot-updater channel set <channel>
```

会改：

- iOS `Info.plist`：`HOT_UPDATER_CHANNEL` = `your_set_channel`
- Android `AndroidManifest.xml`（`<application>` 内）：

```xml
<meta-data android:name="com.hotupdater.CHANNEL" android:value="your_set_channel" />
```

**Expo 项目**：在 `app.json` 的插件配置里给 `channel`，然后：

```bash
npx expo prebuild --clean
```

### 自定义配置路径

非标准目录结构、或有 iOS 扩展（Widget / 通知服务）、或多个 Android 变体时，在 `hot-updater.config.ts` 里声明：

```typescript
export default defineConfig({
  platform: {
    ios: { infoPlistPaths: ["ios/YourApp/Info.plist", "ios/YourAppExtension/Info.plist"] },
    android: {
      androidManifestPaths: [
        "android/app/src/main/AndroidManifest.xml",
        "android/app/src/debug/AndroidManifest.xml",
      ],
    },
  },
});
```

要在执行 `channel set` **之前**配好，这样所有相关文件都会被更新。

## 2. 用新通道重新打 Release 包

bare：`npx react-native run-ios --mode Release` / `run-android --mode Release`；Rock 与 Expo 命令同原文。

## 3. 往该通道发更新

```bash
npx hot-updater deploy -p android -c "<channel>"
```

## 检查当前通道

```tsx title="App.tsx"
import { Text, View } from "react-native";
import { hotUpdater } from "./src/hotUpdater";

export default function App() {
  const channel = hotUpdater.getChannel();
  return (
    <View>
      <Text>当前通道：{channel}</Text>
    </View>
  );
}
```

`getChannel()` 返回的是**生效通道**——若启用过运行时切换，可能与内嵌默认通道不同。

## 关键规则

- 默认通道在构建期嵌入原生包，改它必须重打；
- `deploy -c <channel>` 要与你希望 App 接收更新的通道一致；
- 临时切换用「运行时切换通道」。

---

# 四、更新策略：App Version

> 原文：/docs/guides/update-strategies/app-version

## 概述

App Version 策略让你**手动**控制哪些 App 版本能收到更新：部署时指定精确版本或范围，而不是靠自动的 fingerprint 兼容检测。**这是默认策略。**

## 配置

```typescript title="hot-updater.config.ts (片段)"
export default defineConfig({
  updateStrategy: "appVersion",
});
```

## 版本范围语法（`-t`）

| 写法             | 谁收到更新                  |
| ---------------- | --------------------------- |
| `1.2.3`          | 仅 1.2.3                    |
| `*`              | 所有版本                    |
| `1.2.x`          | 1.2 的任意 patch            |
| `1.2.3 - 1.2.7`  | 1.2.3 ~ 1.2.7（含两端）     |
| `>=1.2.3 <1.2.7` | 1.2.3（含）到 1.2.7（不含） |
| `1.2`            | 等价 `>=1.2.0 <1.3.0`       |
| `~1.2.3`         | 等价 `>=1.2.3 <1.3.0`       |
| `^1.2.3`         | 等价 `>=1.2.3 <2.0.0`       |

## 部署

```bash
npx hot-updater deploy -p android -t "1.x.x"
```

不带 `-t` 时，deploy 会从原生工程读取所选平台的版本；若工程里有多个目标/变体（Xcode targets、Android flavors 各自设置 `versionName`），deploy 无法判断你要哪个，会要求你传 `-t`（`npx hot-updater app-version` 可列出它找到的版本）。

> **注意**：范围写得再宽，也**不会**自动替你校验原生兼容性——每个被瞄准的版本都必须与这份 JS 兼容。

## 客户端

```tsx
export const hotUpdater = HotUpdater.init({
  baseURL: "https://your-update-server.com",
  requestHeaders: { "x-api-key": "<your-client-api-key>" },
  onError: (error) => console.error("Hot Updater failed:", error),
});

export async function checkForAppUpdate() {
  const updateInfo = await hotUpdater.checkForUpdate({ updateStrategy: "appVersion" });
  if (!updateInfo) return;

  const didUpdate = await updateInfo.updateBundle();
  if (didUpdate && updateInfo.shouldForceUpdate) {
    await hotUpdater.reload();
  }
}
```

客户端实际请求的两个端点：

```
GET {baseUrl}/release-catalogs/app-version/:platform/:channelKey/:appVersion
GET {baseUrl}/artifacts/v2/:targetBundleId/from/:currentBundleId
```

其中 `:channelKey` 是通道名的 base64url 编码。

---

# 五、Bundle 签名（Bundle Signing）

> 原文：/docs/guides/bundle-signing

## 为什么需要签名

签名让原生 App **拒绝**那些"签名字节被改过"或"不是由配置的签名密钥授权"的 OTA 产物。Hot Updater 用 **RSA-SHA256**，App 里只嵌**公钥**。

签名只鉴证产物内容，它**不**负责发布对象授权、**不**阻止回滚到更旧的合法签名产物、也**不**替代发布流程的评审与访问控制。

私钥即"发布权"。部署环境保护好私钥时，本地 PEM 就是标准基线；若威胁模型要求更严格的托管，用私钥不可导出的远端签名服务。

| 签名器           | 适用       | 密钥托管               |
| ---------------- | ---------- | ---------------------- |
| 本地 PEM         | 标准基线   | 可导出，由部署环境保管 |
| AWS KMS          | 加固生产   | 不可导出               |
| Google Cloud KMS | 加固生产   | 不可导出               |
| 远程端点         | 视服务而定 | 由兼容的签名服务定义   |

> **重要**：**先发布带公钥的原生包，再部署签名后的 OTA 包**。没有匹配公钥的 App 会拒绝这些包。

## 选择并上线签名器

签名与存储/数据库选型无关。步骤：

1. 为每个 App、每个环境**单独**准备 RSA 签名密钥，并固定其精确标识或不可变版本；
2. 导出 SPKI 公钥到 `keys/public-key.pem`，**提交进仓库**作为原生 App 的信任锚；
3. 在 `hot-updater.config.ts` 启用内置本地签名，或加上对应签名适配器；
4. bare 项目跑 `npx hot-updater keys export-public`；Expo 在 `@hot-updater/expo` 插件里设 `publicKeyPath` 后 prebuild；
5. **发布原生 App**，之后才开始发签名 OTA。

所有签名器都要求 **≥2048 位 RSA** 与 SPKI PEM 公钥（`BEGIN PUBLIC KEY`）；新密钥建议 3072/4096。deploy 会在上传前校验签名，并对"缺失/非法/不匹配的信任锚"**直接失败**。

> 该校验只能看当前工程的原生文件或 Expo 配置，**无法检查已安装的二进制**——所以"deploy 校验通过"不能替代"先发布带公钥的原生包"。

## 本地私钥

见 Local PEM Signing 页面（生成密钥对 → 配置本地签名 → 在受保护的 CI 作业里部署）。

## 加固：AWS KMS / Google Cloud KMS

见对应页面（创建签名密钥、配置 IAM/凭据、固定 key version、导出公钥、用 GitHub Actions OIDC 部署）。GitHub Actions 本身是**身份来源**，不是签名服务。

## 远程签名协议

见 Remote Signing 页面（RSA-SHA256 消息契约、兼容服务实现、请求行为）。

## Expo 与 EAS Build

```bash
npx hot-updater keys export-public --output ./keys/public-key.pem
```

再在 `app.json` 里引用：

```jsonc
{
  "expo": {
    "plugins": [
      ["@hot-updater/expo", { "channel": "production", "publicKeyPath": "./keys/public-key.pem" }],
    ],
  },
}
```

`publicKeyPath` 相对 Expo 工程根。prebuild 时插件校验 RSA SPKI 公钥并嵌入 iOS/Android 原生配置；该文件会自动进入两端 fingerprint，**所以换信任锚必须出新原生包**。插件只读这个公钥文件，不读私钥、不调用签名器。

> **不要把私钥放进 EAS Secrets / eas.json / `.easignore` 送进构建机**；但要确保公钥文件在构建输入里。先发布原生包，再发第一个签名 OTA。

## 手动配置公钥（bare）

```bash
npx hot-updater keys export-public
```

写入：iOS `Info.plist` 的 `HOT_UPDATER_PUBLIC_KEY`；Android `AndroidManifest.xml` 的 `com.hotupdater.PUBLIC_KEY`。若原生工程里已有不同/非法的公钥，命令会打印新旧指纹并默认**取消**替换（`--yes` 才接受替换）。

自定义路径用 `platform.ios.infoPlistPaths` / `platform.android.androidManifestPaths`。移除公钥：`npx hot-updater keys remove [--yes]`（Expo 项目则去掉插件里的 `publicKeyPath` 并 prebuild）。

## 配置组合与结果

| `signing` 配置                    | 原生公钥     | 结果                 |
| --------------------------------- | ------------ | -------------------- |
| 未配置 / 本地 `enabled: false`    | 不存在       | 正常的未签名更新     |
| 未配置 / 本地 `enabled: false`    | 存在         | **更新被拒绝**       |
| 本地 `enabled: true` 或签名适配器 | 存在且匹配   | 校验签名             |
| 本地 `enabled: true` 或签名适配器 | 缺失或不匹配 | **部署或更新被拒绝** |

即：**配置与原生文件必须匹配，Hot Updater 宁可失败也不安装未签名/无法校验的更新。**

## 密钥轮换

当前每个原生 App 只嵌**一个**公钥，且签名格式不含 key ID，所以"就地换 PEM / 挪 KMS alias"**不是**安全的透明轮换：装了旧公钥的 App 会拒绝新密钥签的包。

计划性迁移步骤：

1. 新建签名密钥（不动当前密钥）；
2. 导出并记录新公钥指纹；
3. 发布包含**新公钥**的新原生包；
4. 让旧签名器继续服务"瞄准旧版本"的更新（目标版本范围/指纹不重叠）；
5. 某批用户都信任新公钥后，再把该批次切过去；
6. 这批用户不再需要旧更新后，下线旧签名器。

无缝轮换需要未来的"多密钥/带 key ID"协议。若私钥已泄露：OTA 无法安全地把新密钥教给已安装的 App——禁用签名器、停止 OTA 发布、走应用商店发布新原生包。

## 常见故障

| 报错                     | 处理                                                                                                         |
| ------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `PublicKeyNotConfigured` | 原生包发布时没带公钥：导出/嵌入公钥，重打并发布原生包后再发签名 OTA                                          |
| 签名校验失败             | 签名器公钥与嵌入公钥不一致；Expo 检查 `publicKeyPath`；比对 SPKI SHA-256 指纹；KMS 检查 key ARN/版本与算法   |
| AWS KMS `AccessDenied`   | 确认部署作业拿到限定 repository/environment 的 OIDC 角色，且对精确 key ARN 有 `kms:GetPublicKey`、`kms:Sign` |

---

# 六、安全策略（Security）

> 原文：/docs/policy/security

## 凭据边界

`hot-updater.config.ts` 配置的是**CLI 访问你的基础设施**，不会被打进 RN App（除非你自己 import 或注入）。而 **client handler URL 与 client API Key 是会被打进 App 的**。

| 值                           | 该放哪                                             | 控制什么                                                          |
| ---------------------------- | -------------------------------------------------- | ----------------------------------------------------------------- |
| Client handler URL           | RN 配置                                            | App 联系哪个更新服务                                              |
| Client API Key               | RN 配置（由服务商初始化或 client access API 下发） | OTA 读取与 Insights 写入；可从分发包里提取，不授予任何 admin 权限 |
| 服务商凭据（云 AK、DB 口令） | 本地 CLI、CI secret、服务端配置                    | 云资源/存储/数据库；**绝不进 App**                                |
| Admin Bearer token           | 服务端管理端（如 standalone repository 配置）      | 管理操作；**绝不发给 RN 或控制台前端**                            |
| 签名公钥                     | 原生 App 配置                                      | 校验下载产物的发布者                                              |
| 签名私钥 / 签名服务凭据      | 本地或 CI 私有存储、受保护的签名服务               | 生成产物签名；**绝不进 App**                                      |

> Supabase service-role key、Cloudflare API token 属于"服务商凭据"，**不是** client API Key。

## 配置客户端访问

```tsx
export const hotUpdater = HotUpdater.init({
  baseURL: "<your-update-server-url>",
  requestHeaders: { "x-api-key": "<client-api-key>" },
});
```

托管方案必须用 client key；自建服务端可以有意选择公开访问。

## 私有配置不要进 App

- 本地服务商凭据放 `.env.hotupdater`，**不要进版本库**；
- 自动化用 CI/平台自己的 secret 存储；
- 任何会被内联进 App 的 env 机制，都要配**明确的白名单**——单独换个文件名**不等于**不会泄露。

## Insights 数据

App 只有在装了 Insights 插件时才上报。上报内容标识"安装实例 + 更新状态"；插件的 `setUser` 还会带上你应用的 user ID——请慎重选择、并在登出时清掉。不装插件则完全不上报（原生启动处理与回滚照常工作）。

安装 ID 与插件存储留在设备上、不进设备备份，所以把备份恢复到另一台设备不会复制它们。

---

# 七、验证一次 OTA（Test an OTA update）

> 原文：/docs/get-started/test-ota

**目标**：装一次 Release 包，通过 OTA 改掉界面上的文字与图片，再回滚回原样。原生包只构建一次。

## 开始之前

- 已完成「连接你的 App」，本流程用它的「检查并应用更新」按钮；
- 用一个**没用过**的测试通道（如 `ota-test`），并在打包前设好原生通道，避免既有更新覆盖你的起始界面；
- 在某个人容易打开的界面上放一行文字 **OTA baseline** 和一张本地图片；
- 用已部署的服务端 URL 跑一次 doctor 并修掉提示的问题：

```bash
npx hot-updater doctor --server-base-url https://updates.example.com
```

## 1. 安装 Release 包

```bash
# Expo
npx expo run:android --variant release
npx expo run:ios --configuration Release

# RN CLI
npx react-native run-android --mode Release
# iOS: cd ios && pod install && cd .. && npx react-native run-ios --mode Release
```

必须是加载**内置 JS** 的 Release 包——用 Metro 的开发会话**不会**走 OTA 加载路径。此时应看到 `OTA baseline` 与原图。

## 2. 发布一个可见改动

把文字改成 **OTA verified**、图片换成明显不同的一张。**不要改原生代码、依赖、原生版本号；不要重装 App。**

```bash
# appVersion 策略：-t 用刚装那个 Release 包的原生版本
npx hot-updater deploy -p android -c ota-test -t 4.0.4
```

看到 `Deployment successful` 与一个 **ID** 就记下来。灰度保持默认 100%（也会覆盖命名分桶）。

## 3. 在 App 里应用

1. 点「检查并应用更新」；
2. 等下载完成并自动重启；
3. 确认 `OTA verified` 与新图片都出现；
4. 顺手比对界面上的 Update ID 与部署 ID（示例用 `hotUpdater.getBundleId()` 读取）。

> 保留"可见变化"作为主证据：**ID 在暂存阶段就可能变，但代码没跑起来**。

## 4. 回滚这个测试更新

```bash
npx hot-updater bundle show <id>
npx hot-updater bundle disable <id>
```

再点一次「检查并应用更新」，等待重启，应回到 `OTA baseline` 与原图（前提是该通道之前没有更早的更新；若有，可能回到上一个兼容的启用版本）。

> 这一步验证的是"禁用更新（运维回滚）"；**自动崩溃回滚**是另一套机制。

## 验收表

| 检查项   | 期望结果                                   |
| -------- | ------------------------------------------ |
| 原生包   | Release 包显示出原始文字与图片             |
| OTA 更新 | 重启后出现新文字与新图片，且 ID 与部署一致 |
| 回滚     | 禁用测试更新后，界面回到原始状态           |

若启用了 Insights 插件，去控制台确认"应用/回滚"上报已到达。

## 出问题时的排查表

| 现象                   | 下一步                                                                                   |
| ---------------------- | ---------------------------------------------------------------------------------------- |
| 更新失败               | 用 doctor 的 client-access 诊断检查 App 的 URL 与 client key                             |
| 按钮恢复可点但界面没变 | `bundle show` 检查部署：platform / channel / 版本(或 fingerprint) / 分桶 必须与 App 匹配 |
| ID 变了但界面还是旧的  | 等下载与重启真正完成；重启失败看 App 日志                                                |
| 重启后新界面又消失     | 查启动错误与崩溃历史（`getCrashHistory`）                                                |

---

# 八、本篇未覆盖（可再补"进阶篇"）

| 主题                                                      | 页面                                                                                                         |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Fingerprint 策略                                          | /docs/guides/update-strategies/fingerprint                                                                   |
| 运行时切换通道                                            | /docs/guides/runtime-channel-switch                                                                          |
| Remote Config                                             | /docs/guides/remote-config                                                                                   |
| Console（本地/托管）                                      | /docs/guides/console、/docs/guides/console-deployment                                                        |
| Insights                                                  | /docs/guides/insights                                                                                        |
| Doctor 详解                                               | /docs/guides/doctor                                                                                          |
| 存储清理                                                  | /docs/guides/storage-cleanup                                                                                 |
| 插件系统与自定义适配器                                    | /docs/concepts/plugin-system、/docs/storage-adapters/custom-storage、/docs/database-adapters/custom-database |
| 框架配方全文（Hono/Express/Elysia）                       | /docs/custom/frameworks/*                                                                                    |
| 存储 / 数据库适配器细节                                   | /docs/storage-adapters/_、/docs/database-adapters/_                                                          |
| 托管预设（Cloudflare/Supabase/AWS/Firebase/Vercel/Azure） | /docs/managed/*                                                                                              |
| Brownfield（宿主 App 内嵌 RN）                            | /docs/guides/brownfield                                                                                      |
