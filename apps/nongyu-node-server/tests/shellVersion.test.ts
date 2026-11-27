import { describe, expect, it } from "vitest";
import {
  MODERN_SHELL_MIN_MAJOR,
  classifyShell,
  mapShellVersions,
  shareOf,
  shellMajor,
} from "../src/modules/dashboard/shellVersion.js";

describe("壳版本判定", () => {
  it("5.x 及以上为新壳，4.x 为老壳", () => {
    expect(MODERN_SHELL_MIN_MAJOR).toBe(5);
    expect(classifyShell("5.1.0")).toBe("modern");
    expect(classifyShell("5.0.0")).toBe("modern");
    expect(classifyShell("6.0.0")).toBe("modern");
    expect(classifyShell("4.0.4")).toBe("legacy");
    expect(classifyShell("4.9.9")).toBe("legacy");
  });

  it("开发态与非法形态归为未知，不得误判成新壳", () => {
    expect(classifyShell("0.0.0-dev")).toBe("unknown");
    expect(classifyShell("")).toBe("unknown");
    expect(classifyShell("dev")).toBe("unknown");
    expect(shellMajor("5.1.0")).toBe(5);
    expect(shellMajor("dev")).toBeNull();
  });
});

describe("占比", () => {
  it("四舍五入到 4 位，分母为 0 或非法时返回 0", () => {
    expect(shareOf(1, 3)).toBe(0.3333);
    expect(shareOf(2, 3)).toBe(0.6667);
    expect(shareOf(0, 0)).toBe(0);
    expect(shareOf(Number.NaN, 10)).toBe(0);
  });
});

describe("mapShellVersions", () => {
  const versionCodes = new Map<string, number>([
    ["android:5.1.0", 10],
    ["all:4.0.4", 8],
  ]);
  const versionCodeOf = (platform: string, version: string) =>
    versionCodes.get(`${platform}:${version}`) ?? versionCodes.get(`all:${version}`) ?? null;

  it("按版本降序、互斥计数，并汇总新老壳占比", () => {
    const summary = mapShellVersions(
      {
        items: [
          {
            app_version: "4.0.4",
            platform: "android",
            user_count: 25,
            last_seen_at_ms: 1_770_000_000_000,
          },
          {
            app_version: "5.1.0",
            platform: "android",
            user_count: 70,
            last_seen_at_ms: 1_770_000_600_000,
          },
          {
            app_version: "5.1.0",
            platform: "ios",
            user_count: 5,
            last_seen_at_ms: 1_770_000_900_000,
          },
        ],
      },
      versionCodeOf,
      { days: 7, from: "2026-02-01", to: "2026-02-07" },
    );

    expect(summary.totalDeviceCount).toBe(100);
    expect(summary.items.map((item) => item.appVersion)).toEqual(["5.1.0", "4.0.4", "5.1.0"]);
    expect(summary.items[0].share).toBe(0.7);
    expect(summary.items[0].versionCode).toBe(10);
    expect(summary.items[0].lastSeenAt).toBe(new Date(1_770_000_600_000).toISOString());
    // 4.0.4 只在 app_versions 的 all 通配里出现 → 回退命中
    expect(summary.items[1].versionCode).toBe(8);
    expect(summary.items[1].shell).toBe("legacy");
    expect(summary.shellTotals).toEqual([
      { shell: "modern", deviceCount: 75, share: 0.75 },
      { shell: "legacy", deviceCount: 25, share: 0.25 },
    ]);
  });

  it("跳过空版本与 0 人记录，Track 异常时返回空分布", () => {
    const empty = mapShellVersions(null, versionCodeOf, { days: 30, from: "a", to: "b" });
    expect(empty.items).toEqual([]);
    expect(empty.shellTotals).toEqual([]);
    expect(empty.totalDeviceCount).toBe(0);

    const withNoise = mapShellVersions(
      {
        items: [
          { app_version: "", platform: "android", user_count: 3 },
          { app_version: "5.1.0", platform: "android", user_count: 0 },
          { app_version: "dev", platform: "android", user_count: 2 },
        ],
      },
      versionCodeOf,
      { days: 1, from: "2026-02-07", to: "2026-02-07" },
    );
    expect(withNoise.items).toHaveLength(1);
    expect(withNoise.items[0].shell).toBe("unknown");
    expect(withNoise.items[0].versionCode).toBeNull();
  });
});
