import { create } from "zustand";
import { appStorage, WEBVPN_ENABLED_KEY } from "@/storage/mmkv";

/** 读取偏好：缺省 = 不走 WebVPN（产品约定：默认关闭） */
function readWebVpnEnabled(): boolean {
  const raw = appStorage.getString(WEBVPN_ENABLED_KEY);
  return raw === "1";
}

type WebVpnPrefsState = {
  /** true = 允许直连失败时改经 WebVPN；false = 永远直连 */
  webVpnEnabled: boolean;
  setWebVpnEnabled: (value: boolean) => void;
};

/**
 * 校外访问（WebVPN）全局偏好（设备级，登出不清除）。
 *
 * 只影响**传输层**：教务与统一认证请求是否改写成 webvpn 编码地址。
 * 关闭时行为与改造前完全一致（直连、不改写）。
 */
export const useWebVpnPrefsStore = create<WebVpnPrefsState>((set) => ({
  webVpnEnabled: readWebVpnEnabled(),
  setWebVpnEnabled: (value) => {
    appStorage.set(WEBVPN_ENABLED_KEY, value ? "1" : "0");
    set({ webVpnEnabled: value });
  },
}));

/** 非 Hook 场景读取当前值（如传输层桥接函数） */
export function isWebVpnEnabled(): boolean {
  return useWebVpnPrefsStore.getState().webVpnEnabled;
}
