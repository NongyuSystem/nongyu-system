import { Button } from "antd";
import { useEffect, useEffectEvent, useRef, useState } from "react";
import type { Layouts } from "react-grid-layout";
import { DashboardGrid, type DashboardGridData } from "../components/dashboard/DashboardGrid";
import { TrackSampleRateBar } from "../components/dashboard/TrackSampleRateBar";
import { PageFrame } from "../components/layout/PageFrame";
import { useForegroundRefresh } from "../hooks/useForegroundRefresh";
import {
  fetchDashboardOverview,
  fetchShellVersions,
  fetchTrackCrashes,
  fetchTrackDims,
  fetchTrackOverview,
  fetchTrackTrend,
  fetchUserDistribution,
  fetchUserGrowth,
} from "../lib/adminApi";
import { FOREGROUND_REFRESH_INTERVAL_MS } from "../lib/constants";
import { useAuthStore } from "../stores/authStore";
import {
  clearDashboardPrefs,
  defaultDashboardPrefs,
  mergeDashboardLayouts,
  readDashboardPrefs,
  writeDashboardPrefs,
} from "../lib/dashboardPrefs";
import type {
  DashboardErrors,
  DashboardLoadKey,
  DashboardPending,
  DashboardPrefsV1,
  GrowthRange,
  PerfRange,
  ShellVersionRange,
  TrackDims,
  UserDistribution,
  UserGrowth,
  DashboardOverview,
  ShellVersions,
  TrackCrashPage,
  TrackOverview,
  TrackTrend,
} from "../types/dashboard";
import "react-grid-layout/css/styles.css";
import "react-resizable/css/styles.css";
import { growthRangeBounds, perfRangeBounds } from "../lib/perfRange";
import {
  createRequestLimit,
  DASHBOARD_MAX_CONCURRENCY,
  runKeyedTask,
} from "../lib/dashboardRequest";

const EMPTY_DATA: DashboardGridData = {
  overview: null,
  growth: null,
  distribution: null,
  trackOverview: null,
  dauTrend: null,
  onlinePeakTrend: null,
  screenViews: [],
  screenDwell: [],
  buttonClicks: [],
  perfP50: [],
  perfP95: [],
  webVitalP50: [],
  webVitalP95: [],
  crashes: null,
  shellVersions: null,
};

/** 本库指标（Node BFF 直查 MySQL） */
const CORE_KEYS: DashboardLoadKey[] = ["overview", "growth", "distribution"];

/** 埋点指标（Node BFF 代理 Track） */
const TRACK_KEYS: DashboardLoadKey[] = [
  "trackOverview",
  "screenViews",
  "screenDwell",
  "buttonClicks",
  "perfP50",
  "perfP95",
  "webVitalP50",
  "webVitalP95",
  "crashes",
  "dauTrend",
  "onlinePeakTrend",
  "shellVersions",
];

const ALL_KEYS: DashboardLoadKey[] = [...CORE_KEYS, ...TRACK_KEYS];

function withoutWebPerf(items: { dimKey: string; dimValue: string; metricValue: number }[]) {
  return items.filter((item) => !item.dimValue.startsWith("cwv_"));
}

function withoutWebHome(items: { dimKey: string; dimValue: string; metricValue: number }[]) {
  return items.filter((item) => item.dimValue !== "web_home");
}

/** 按 perfRange 拉取 App 性能分位（1d 走默认今日；多日带 from/to） */
function fetchAppPerfDims(metric: "perf_p50" | "perf_p95", range: PerfRange) {
  if (range === "1d") return fetchTrackDims(metric);
  const { from, to } = perfRangeBounds(range);
  return fetchTrackDims(metric, undefined, { from, to });
}

type DashboardTask = {
  run: () => Promise<unknown>;
  apply: (value: unknown) => void;
};

export function DashboardPage() {
  const isSuperAdmin = useAuthStore((state) => state.user?.role === 2);
  const [prefs, setPrefs] = useState<DashboardPrefsV1>(() => readDashboardPrefs());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;
  /** 与 react-grid-layout 同步的最新 layouts；persist 时必须用它，不能读可能滞后的 prefsRef */
  const layoutsDraftRef = useRef<Layouts>(prefs.layouts as Layouts);

  useEffect(() => {
    layoutsDraftRef.current = prefs.layouts as Layouts;
  }, [prefs.layouts]);

  const [data, setData] = useState<DashboardGridData>(EMPTY_DATA);
  /** 卡级错误：哪一路失败只有对应卡片报错 */
  const [errors, setErrors] = useState<DashboardErrors>({});
  const [pending, setPending] = useState<DashboardPending>({});
  const [crashPage, setCrashPage] = useState(1);
  const crashPageRef = useRef(crashPage);
  crashPageRef.current = crashPage;
  /** 本页实例的并发闸门：在途请求上限 4，卸载后不会堵住下一次进入 */
  const runLimitedRef = useRef(createRequestLimit(DASHBOARD_MAX_CONCURRENCY));

  function setKeyError(key: DashboardLoadKey, message: string | null) {
    setErrors((prev) => {
      if (message === null) {
        if (prev[key] === undefined) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      }
      if (prev[key] === message) return prev;
      return { ...prev, [key]: message };
    });
  }

  function setKeyPending(key: DashboardLoadKey, busy: boolean) {
    setPending((prev) => {
      if (prev[key] === busy) return prev;
      return { ...prev, [key]: busy };
    });
  }

  /** 单路请求与回填：区间类参数一律读最新 prefs（persistPrefs 会同步刷新 ref） */
  function buildTask(key: DashboardLoadKey): DashboardTask {
    const current = prefsRef.current;
    const growthRange = current.growthRange;
    const perfRange = current.perfRange ?? "1d";
    const trackTrendRange = current.trackTrendRange ?? "7d";
    const shellRange = current.shellVersionRange ?? 7;
    const trendBounds = growthRangeBounds(trackTrendRange);

    switch (key) {
      case "overview":
        return {
          run: fetchDashboardOverview,
          apply: (value) => setData((prev) => ({ ...prev, overview: value as DashboardOverview })),
        };
      case "growth":
        return {
          run: () => fetchUserGrowth(growthRange),
          apply: (value) => setData((prev) => ({ ...prev, growth: value as UserGrowth })),
        };
      case "distribution":
        return {
          run: fetchUserDistribution,
          apply: (value) =>
            setData((prev) => ({ ...prev, distribution: value as UserDistribution })),
        };
      case "trackOverview":
        return {
          run: fetchTrackOverview,
          apply: (value) => setData((prev) => ({ ...prev, trackOverview: value as TrackOverview })),
        };
      case "screenViews":
        return {
          run: () => fetchTrackDims("screen_views"),
          apply: (value) =>
            setData((prev) => ({
              ...prev,
              screenViews: withoutWebHome((value as TrackDims).items),
            })),
        };
      case "screenDwell":
        return {
          run: () => fetchTrackDims("screen_dwell_avg"),
          apply: (value) =>
            setData((prev) => ({
              ...prev,
              screenDwell: withoutWebHome((value as TrackDims).items),
            })),
        };
      case "buttonClicks":
        return {
          run: () => fetchTrackDims("button_clicks"),
          apply: (value) =>
            setData((prev) => ({ ...prev, buttonClicks: (value as TrackDims).items })),
        };
      case "perfP50":
        return {
          run: () => fetchAppPerfDims("perf_p50", perfRange),
          apply: (value) =>
            setData((prev) => ({
              ...prev,
              perfP50: withoutWebPerf((value as TrackDims).items),
            })),
        };
      case "perfP95":
        return {
          run: () => fetchAppPerfDims("perf_p95", perfRange),
          apply: (value) =>
            setData((prev) => ({
              ...prev,
              perfP95: withoutWebPerf((value as TrackDims).items),
            })),
        };
      case "webVitalP50":
        return {
          run: () => fetchTrackDims("perf_p50", undefined, { platform: "web", namePrefix: "cwv_" }),
          apply: (value) =>
            setData((prev) => ({ ...prev, webVitalP50: (value as TrackDims).items })),
        };
      case "webVitalP95":
        return {
          run: () => fetchTrackDims("perf_p95", undefined, { platform: "web", namePrefix: "cwv_" }),
          apply: (value) =>
            setData((prev) => ({ ...prev, webVitalP95: (value as TrackDims).items })),
        };
      case "crashes":
        return {
          run: () => fetchTrackCrashes(crashPageRef.current, 10),
          apply: (value) => setData((prev) => ({ ...prev, crashes: value as TrackCrashPage })),
        };
      case "dauTrend":
        return {
          run: () => fetchTrackTrend("dau", trendBounds.from, trendBounds.to),
          apply: (value) => setData((prev) => ({ ...prev, dauTrend: value as TrackTrend })),
        };
      case "onlinePeakTrend":
        return {
          run: () => fetchTrackTrend("online_peak", trendBounds.from, trendBounds.to),
          apply: (value) => setData((prev) => ({ ...prev, onlinePeakTrend: value as TrackTrend })),
        };
      case "shellVersions":
        return {
          run: () => fetchShellVersions(shellRange),
          apply: (value) => setData((prev) => ({ ...prev, shellVersions: value as ShellVersions })),
        };
    }
  }

  /** 逐路并发拉取：Promise.all 只等全部 settle，任一失败只标记它自己那一路 */
  const runKeys = useEffectEvent(async (keys: DashboardLoadKey[], silent = false) => {
    if (!silent) {
      for (const key of keys) setKeyError(key, null);
    }
    await Promise.all(
      keys.map((key) => {
        const task = buildTask(key);
        return runKeyedTask({
          key,
          run: task.run,
          apply: task.apply,
          silent,
          runLimited: runLimitedRef.current,
          setError: setKeyError,
          setPending: setKeyPending,
        });
      }),
    );
  });

  useEffect(() => {
    void runKeys(ALL_KEYS);
  }, []);

  useForegroundRefresh(
    () => {
      void runKeys(ALL_KEYS, true);
    },
    { intervalMs: FOREGROUND_REFRESH_INTERVAL_MS },
  );

  function persistPrefs(next: DashboardPrefsV1) {
    // 同步刷新 ref：紧随其后的 buildTask 需要读到新区间
    prefsRef.current = next;
    setPrefs(next);
    writeDashboardPrefs(next);
  }

  function handleLayoutsChange(layouts: Layouts) {
    const merged = mergeDashboardLayouts(prefsRef.current.layouts, layouts);
    layoutsDraftRef.current = merged as Layouts;
    setPrefs((prev) => ({ ...prev, layouts: merged }));
  }

  function handleLayoutPersist() {
    const merged = mergeDashboardLayouts(prefsRef.current.layouts, layoutsDraftRef.current);
    const next: DashboardPrefsV1 = {
      ...prefsRef.current,
      layouts: merged,
    };
    layoutsDraftRef.current = merged as Layouts;
    persistPrefs(next);
  }

  function handleGrowthRangeChange(range: GrowthRange) {
    persistPrefs({ ...prefsRef.current, growthRange: range });
    void runKeys(["growth"]);
  }

  function handlePerfRangeChange(range: PerfRange) {
    persistPrefs({ ...prefsRef.current, perfRange: range });
    void runKeys(["perfP50", "perfP95"]);
  }

  function handleTrackTrendRangeChange(range: GrowthRange) {
    persistPrefs({ ...prefsRef.current, trackTrendRange: range });
    void runKeys(["dauTrend", "onlinePeakTrend"]);
  }

  function handleShellRangeChange(range: ShellVersionRange) {
    persistPrefs({ ...prefsRef.current, shellVersionRange: range });
    void runKeys(["shellVersions"]);
  }

  function handleCrashPageChange(page: number) {
    // 先更新 ref：crashes 的 loader 读 crashPageRef
    crashPageRef.current = page;
    setCrashPage(page);
    void runKeys(["crashes"]);
  }

  function handleResetLayout() {
    clearDashboardPrefs();
    const next = defaultDashboardPrefs();
    persistPrefs(next);
    void runKeys(ALL_KEYS);
  }

  function handleRefresh() {
    void runKeys(ALL_KEYS);
  }

  return (
    <PageFrame
      bare
      className="max-w-[1600px]"
      title="数据大屏"
      description="查看运行状态与用户行为。宽屏可拖动画布卡片；窄屏仅纵向浏览。"
      actions={
        <>
          <Button onClick={handleRefresh}>刷新</Button>
          <Button onClick={handleResetLayout}>恢复默认布局</Button>
        </>
      }
    >
      <TrackSampleRateBar visible={isSuperAdmin} />
      <DashboardGrid
        prefs={prefs}
        data={data}
        errors={errors}
        pending={pending}
        onLayoutsChange={handleLayoutsChange}
        onLayoutPersist={handleLayoutPersist}
        onGrowthRangeChange={(range) => {
          handleGrowthRangeChange(range);
        }}
        onPerfRangeChange={handlePerfRangeChange}
        onTrackTrendRangeChange={handleTrackTrendRangeChange}
        onCrashPageChange={handleCrashPageChange}
        onShellRangeChange={(range) => {
          handleShellRangeChange(range);
        }}
        onRetry={(keys) => {
          void runKeys(keys);
        }}
      />
    </PageFrame>
  );
}
