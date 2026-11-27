# nongyu-ota

农屿自建 OTA（基于 [hot-updater](https://hot-updater.dev)）的封装包。

> 契约文档：`docs/nongyu-rn-app/specs/自建OTA客户端接入.md`
> 技术研究：`docs/nongyu-rn-app/tech/JS热更自建-hot-updater文档整理.md`

## 子路径

| 子路径              | 状态      | 说明                                            |
| ------------------- | --------- | ----------------------------------------------- |
| `nongyu-ota/client` | ✅ 已实现 | 客户端运行时封装（懒加载 + 可降级）             |
| `nongyu-ota/server` | ⬜ 未实现 | 服务端（`createHotUpdater` + DB + 存储 + 灰度） |

服务端未实现前，客户端只会「检查不到更新」，不会报错。

## 用法

```ts
// apps/nongyu-rn-app/src/modules/ota/index.ts
import { createOtaClient } from "nongyu-ota/client";
import { OTA_API_KEY, OTA_BASE_URL, OTA_CHANNEL } from "@/config/env";

export const ota = createOtaClient({
  baseURL: OTA_BASE_URL,
  apiKey: OTA_API_KEY,
  channel: OTA_CHANNEL,
});
```

根组件包装：

```tsx
// apps/nongyu-rn-app/app/_layout.tsx
export default ota.wrapRoot(RootLayout);
```

## 设计要点

1. **懒加载**：`@hot-updater/react-native` 只在 `baseURL` 已配置时才 `require`。
   未配置或原生模块缺失时不触碰原生侧，App 一定可以启动（含旧壳 / Expo Go）。
2. **窄接口**：业务层只面对 `OtaClient`，不直接依赖 hot-updater 的类型，
   便于后续替换实现或接服务端灰度策略。
3. **失败不打扰**：`onError` 只记录，不弹窗、不阻塞启动。

## 原生前置

客户端含原生模块，`app.json` 已声明 `@hot-updater/expo` 插件（channel=`production`）。
**首次接入 / 插件参数变更后必须重新 prebuild 并打新壳**，否则 OTA 不生效。
