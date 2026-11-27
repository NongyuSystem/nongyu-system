import { useEffect, useRef } from "react";
import { Grid, Select } from "antd";
import {
  Responsive as ResponsiveRaw,
  WidthProvider as WidthProviderRaw,
  type Layout,
  type Layouts,
} from "react-grid-layout";
import type {
  DashboardErrors,
  DashboardLoadKey,
  DashboardOverview,
  DashboardPending,
  DashboardPrefsV1,
  GrowthRange,
  PerfRange,
  ShellVersionRange,
  ShellVersions,
  TrackCrashPage,
  TrackDimItem,
  TrackOverview,
  TrackTrend,
  UserDistribution,
  UserGrowth,
} from "../../types/dashboard";
import {
  GRID_BREAKPOINTS,
  GRID_COLS,
  GRID_ROW_HEIGHT,
  type WidgetId,
} from "../../lib/dashboardLayout";
import { formatOnlinePeakHint } from "../../lib/perfRange";
import { ActiveDaysRankingCard } from "./ActiveDaysRankingCard";
import { ChartCard } from "./ChartCard";
import { CrashesTable } from "./CrashesTable";
import {
  barOption,
  buttonClicksBarOption,
  dimBarOption,
  dwellBarOption,
  growthOption,
  perfOption,
  pieOption,
  SHELL_LABEL,
  shellSharePieOption,
  trackTrendOption,
  webVitalsOption,
} from "./dashboardCharts";
import { EchartsBlock } from "./EchartsBlock";
import { KpiCard } from "./KpiCard";
import { ShellVersionsTable } from "./ShellVersionsTable";
import { SortableChartCard } from "./SortableChartCard";
import { WebVitalsGuide } from "./WebVitalsGuide";

/** CJS 命名导出偶发带着 `.default`；解包后再交给 WidthProvider，避免 React #130 */
function unwrapCjsComponent<T>(mod: T | { default: T }): T {
  if (
    mod &&
    typeof mod === "object" &&
    "default" in mod &&
    typeof (mod as { default: unknown }).default === "function"
  ) {
    return (mod as { default: T }).default;
  }
  return mod as T;
}

const ResponsiveGridLayout = unwrapCjsComponent(WidthProviderRaw)(
  unwrapCjsComponent(ResponsiveRaw),
);

const RANGE_OPTIONS = [
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
  { value: "90d", label: "近 90 天" },
  { value: "180d", label: "近半年" },
  { value: "365d", label: "近一年" },
];

const PERF_RANGE_OPTIONS = [
  { value: "1d", label: "今天" },
  { value: "7d", label: "近 7 天" },
  { value: "30d", label: "近 30 天" },
];

const SHELL_RANGE_OPTIONS = [
  { value: 1, label: "今天" },
  { value: 7, label: "近 7 天" },
  { value: 30, label: "近 30 天" },
];

export type DashboardGridData = {
  overview: DashboardOverview | null;
  growth: UserGrowth | null;
  distribution: UserDistribution | null;
  trackOverview: TrackOverview | null;
  dauTrend: TrackTrend | null;
  onlinePeakTrend: TrackTrend | null;
  screenViews: TrackDimItem[];
  screenDwell: TrackDimItem[];
  buttonClicks: TrackDimItem[];
  perfP50: TrackDimItem[];
  perfP95: TrackDimItem[];
  webVitalP50: TrackDimItem[];
  webVitalP95: TrackDimItem[];
  crashes: TrackCrashPage | null;
  shellVersions: ShellVersions | null;
};

type DashboardWidgetArgs = {
  data: DashboardGridData;
  errors: DashboardErrors;
  pending: DashboardPending;
  growthRange: GrowthRange;
  perfRange: PerfRange;
  trackTrendRange: GrowthRange;
  shellRange: ShellVersionRange;
  layoutEditable: boolean;
  onGrowthRangeChange: (range: GrowthRange) => void;
  onPerfRangeChange: (range: PerfRange) => void;
  onTrackTrendRangeChange: (range: GrowthRange) => void;
  onCrashPageChange: (page: number) => void;
  onShellRangeChange: (range: ShellVersionRange) => void;
  onRetry: (keys: DashboardLoadKey[]) => void;
};

/** 卡级错误：多路共用的卡取第一个失败的那一路 */
function firstError(errors: DashboardErrors, keys: DashboardLoadKey[]): string | null {
  for (const key of keys) {
    const message = errors[key];
    if (message) return message;
  }
  return null;
}

function isBusy(pending: DashboardPending, keys: DashboardLoadKey[]): boolean {
  return keys.some((key) => pending[key] === true);
}

/** 只有「首次加载 / 重试且还没有数据」才显示加载中，避免静默刷新闪烁 */
function cardState(
  args: DashboardWidgetArgs,
  keys: DashboardLoadKey[],
  hasData: boolean,
): { loading: boolean; error: string | null; onRetry: () => void } {
  return {
    loading: isBusy(args.pending, keys) && !hasData,
    error: firstError(args.errors, keys),
    onRetry: () => args.onRetry(keys),
  };
}

export function DashboardGrid({
  prefs,
  data,
  errors,
  pending,
  onLayoutsChange,
  onLayoutPersist,
  onGrowthRangeChange,
  onPerfRangeChange,
  onTrackTrendRangeChange,
  onCrashPageChange,
  onShellRangeChange,
  onRetry,
}: {
  prefs: DashboardPrefsV1;
  data: DashboardGridData;
  errors: DashboardErrors;
  pending: DashboardPending;
  onLayoutsChange: (layouts: Layouts) => void;
  onLayoutPersist: () => void;
  onGrowthRangeChange: (range: GrowthRange) => void;
  onPerfRangeChange: (range: PerfRange) => void;
  onTrackTrendRangeChange: (range: GrowthRange) => void;
  onCrashPageChange: (page: number) => void;
  onShellRangeChange: (range: ShellVersionRange) => void;
  onRetry: (keys: DashboardLoadKey[]) => void;
}) {
  const screens = Grid.useBreakpoint();
  /** ≥ lg(992) 才允许拖拽/缩放；窄屏仅浏览 */
  const canEditLayout = screens.lg ?? false;
  /** 忽略挂载/断点切换时 RGL 自动 compact 触发的 onLayoutChange，避免覆盖 localStorage 布局 */
  const layoutTouchedRef = useRef(false);
  /** RGL 先 onDragStop/onResizeStop 再 onLayoutChange；持久化必须等 layout 变更后再写 */
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    return () => {
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    };
  }, []);

  function scheduleLayoutPersist() {
    if (persistTimerRef.current) clearTimeout(persistTimerRef.current);
    persistTimerRef.current = setTimeout(() => {
      onLayoutPersist();
    }, 80);
  }

  return (
    <ResponsiveGridLayout
      className="dashboard-grid"
      layouts={prefs.layouts as Layouts}
      breakpoints={GRID_BREAKPOINTS}
      cols={GRID_COLS}
      rowHeight={GRID_ROW_HEIGHT}
      margin={canEditLayout ? [16, 16] : [10, 10]}
      compactType="vertical"
      isDraggable={canEditLayout}
      isResizable={canEditLayout}
      draggableHandle=".dashboard-drag-handle"
      draggableCancel=".dashboard-no-drag,input,button,textarea,.ant-select,.ant-pagination,.ant-segmented"
      onLayoutChange={(_current: Layout[], all: Layouts) => {
        if (!layoutTouchedRef.current) return;
        onLayoutsChange(all);
        scheduleLayoutPersist();
      }}
      onDragStart={() => {
        layoutTouchedRef.current = true;
      }}
      onResizeStart={() => {
        layoutTouchedRef.current = true;
      }}
    >
      {renderWidgets({
        data,
        errors,
        pending,
        growthRange: prefs.growthRange,
        perfRange: prefs.perfRange ?? "1d",
        trackTrendRange: prefs.trackTrendRange ?? "7d",
        shellRange: prefs.shellVersionRange ?? 7,
        layoutEditable: canEditLayout,
        onGrowthRangeChange,
        onPerfRangeChange,
        onTrackTrendRangeChange,
        onCrashPageChange,
        onShellRangeChange,
        onRetry,
      })}
    </ResponsiveGridLayout>
  );
}

function renderWidgets(args: DashboardWidgetArgs) {
  const ids: WidgetId[] = [
    "kpi-total-users",
    "kpi-dau",
    "kpi-online",
    "kpi-online-peak",
    "kpi-today-new",
    "kpi-web-pv",
    "chart-user-growth",
    "chart-dau-trend",
    "chart-online-peak-trend",
    "chart-active-days-ranking",
    "chart-gender",
    "chart-college",
    "chart-grade",
    "chart-device",
    "chart-screen-views",
    "chart-screen-dwell",
    "chart-button-clicks",
    "chart-perf",
    "chart-web-vitals",
    "table-crashes",
    "chart-shell-versions",
    "table-shell-versions",
  ];
  return ids.map((id) => <div key={id}>{widgetBody(id, args)}</div>);
}

/** 饼图下方一句话摘要：新壳 / 老壳 人数与总数，口径按用户去重 */
function shellTotalsHint(data: ShellVersions | null): string {
  if (!data || data.totalDeviceCount <= 0) return "暂无壳版本上报";
  const parts = data.shellTotals.map((row) => `${SHELL_LABEL[row.shell]} ${row.deviceCount} 人`);
  return `按用户去重 · 共 ${data.totalDeviceCount} 人（${parts.join(" / ")}）`;
}

function trackTrendRangeSelect(range: GrowthRange, onChange: (range: GrowthRange) => void) {
  return (
    <Select
      size="small"
      value={range}
      options={RANGE_OPTIONS}
      onChange={(value) => onChange(value as GrowthRange)}
      className="min-w-28"
    />
  );
}

function widgetBody(id: WidgetId, args: DashboardWidgetArgs) {
  const { data, layoutEditable } = args;
  if (id === "kpi-total-users") {
    return (
      <KpiCard
        title="总用户数"
        value={data.overview?.totalUsers ?? null}
        hint={data.overview ? `其中管理员 ${data.overview.totalAdmins}` : "含管理员子集"}
        layoutEditable={layoutEditable}
        {...cardState(args, ["overview"], data.overview !== null)}
      />
    );
  }
  if (id === "kpi-dau") {
    return (
      <KpiCard
        title="今日日活"
        value={data.trackOverview?.dau ?? null}
        hint="当日至少一次打开 App"
        layoutEditable={layoutEditable}
        {...cardState(args, ["trackOverview"], data.trackOverview !== null)}
      />
    );
  }
  if (id === "kpi-online") {
    return (
      <KpiCard
        title="当前在线"
        value={data.overview?.onlineUsers ?? null}
        hint="近 10 分钟有心跳"
        layoutEditable={layoutEditable}
        {...cardState(args, ["overview"], data.overview !== null)}
      />
    );
  }
  if (id === "kpi-online-peak") {
    const peak = data.trackOverview ? (data.trackOverview.onlinePeak ?? 0) : null;
    return (
      <KpiCard
        title="今日最高同时在线"
        value={peak}
        hint={
          peak === null
            ? "当日定时采样峰值"
            : formatOnlinePeakHint(peak, data.trackOverview?.onlinePeakAtMs ?? null)
        }
        hintTitle="当日定时采样峰值；时刻为首次达到该人数的时间"
        layoutEditable={layoutEditable}
        {...cardState(args, ["trackOverview"], data.trackOverview !== null)}
      />
    );
  }
  if (id === "kpi-today-new") {
    return (
      <KpiCard
        title="今日新增"
        value={data.overview?.todayNewUsers ?? null}
        hint="今日完成注册的用户"
        layoutEditable={layoutEditable}
        {...cardState(args, ["overview"], data.overview !== null)}
      />
    );
  }
  if (id === "kpi-web-pv") {
    return (
      <KpiCard
        title="今日官网访问"
        value={data.trackOverview?.webScreenViewCount ?? null}
        hint="每次打开/刷新官网计 1 次（PV），不含 App 页面浏览"
        layoutEditable={layoutEditable}
        {...cardState(args, ["trackOverview"], data.trackOverview !== null)}
      />
    );
  }
  if (id === "chart-user-growth") {
    const option = data.growth ? growthOption(data.growth) : null;
    return (
      <ChartCard
        title="用户增长趋势"
        empty={!option}
        layoutEditable={layoutEditable}
        {...cardState(args, ["growth"], option !== null)}
        extra={
          <Select
            size="small"
            value={args.growthRange}
            options={RANGE_OPTIONS}
            onChange={(value) => args.onGrowthRangeChange(value as GrowthRange)}
            className="min-w-28"
          />
        }
      >
        {option ? <EchartsBlock option={option} /> : null}
      </ChartCard>
    );
  }
  if (id === "chart-dau-trend") {
    const option = trackTrendOption(data.dauTrend);
    return (
      <ChartCard
        title="日活趋势"
        empty={!option}
        layoutEditable={layoutEditable}
        {...cardState(args, ["dauTrend"], option !== null)}
        extra={trackTrendRangeSelect(args.trackTrendRange, args.onTrackTrendRangeChange)}
      >
        {option ? <EchartsBlock option={option} /> : null}
      </ChartCard>
    );
  }
  if (id === "chart-online-peak-trend") {
    const option = trackTrendOption(data.onlinePeakTrend);
    return (
      <ChartCard
        title="最高同时在线趋势"
        empty={!option}
        layoutEditable={layoutEditable}
        {...cardState(args, ["onlinePeakTrend"], option !== null)}
        extra={trackTrendRangeSelect(args.trackTrendRange, args.onTrackTrendRangeChange)}
      >
        {option ? <EchartsBlock option={option} /> : null}
      </ChartCard>
    );
  }
  if (id === "chart-active-days-ranking") {
    return <ActiveDaysRankingCard layoutEditable={layoutEditable} />;
  }
  if (id === "chart-gender") {
    return (
      <SortableChartCard
        title="性别分布"
        layoutEditable={layoutEditable}
        {...cardState(args, ["distribution"], data.distribution !== null)}
        buildOption={(sortOrder) =>
          data.distribution ? pieOption(data.distribution.gender, sortOrder) : null
        }
      />
    );
  }
  if (id === "chart-college") {
    return (
      <SortableChartCard
        title="学院分布"
        layoutEditable={layoutEditable}
        {...cardState(args, ["distribution"], data.distribution !== null)}
        buildOption={(sortOrder) =>
          data.distribution ? barOption(data.distribution.college, true, sortOrder) : null
        }
      />
    );
  }
  if (id === "chart-grade") {
    return (
      <SortableChartCard
        title="年级分布"
        layoutEditable={layoutEditable}
        {...cardState(args, ["distribution"], data.distribution !== null)}
        buildOption={(sortOrder) =>
          data.distribution ? barOption(data.distribution.grade, false, sortOrder) : null
        }
      />
    );
  }
  if (id === "chart-device") {
    return (
      <SortableChartCard
        title="设备品牌分布"
        layoutEditable={layoutEditable}
        {...cardState(args, ["distribution"], data.distribution !== null)}
        buildOption={(sortOrder) =>
          data.distribution ? pieOption(data.distribution.deviceBrand, sortOrder) : null
        }
      />
    );
  }
  if (id === "chart-screen-views") {
    return (
      <SortableChartCard
        title="页面使用次数"
        layoutEditable={layoutEditable}
        {...cardState(args, ["screenViews"], data.screenViews.length > 0)}
        buildOption={(sortOrder) => dimBarOption(data.screenViews, sortOrder)}
      />
    );
  }
  if (id === "chart-screen-dwell") {
    return (
      <SortableChartCard
        title="页均停留时长"
        layoutEditable={layoutEditable}
        {...cardState(args, ["screenDwell"], data.screenDwell.length > 0)}
        buildOption={(sortOrder) => dwellBarOption(data.screenDwell, sortOrder)}
      />
    );
  }
  if (id === "chart-button-clicks") {
    return (
      <SortableChartCard
        title="按钮点击分布"
        layoutEditable={layoutEditable}
        {...cardState(args, ["buttonClicks"], data.buttonClicks.length > 0)}
        buildOption={(sortOrder) => buttonClicksBarOption(data.buttonClicks, sortOrder)}
      />
    );
  }
  if (id === "chart-perf") {
    const hasData = data.perfP50.length > 0 || data.perfP95.length > 0;
    return (
      <SortableChartCard
        title="应用性能"
        layoutEditable={layoutEditable}
        {...cardState(args, ["perfP50", "perfP95"], hasData)}
        extraBeforeSort={
          <Select
            size="small"
            value={args.perfRange}
            options={PERF_RANGE_OPTIONS}
            onChange={(value) => args.onPerfRangeChange(value as PerfRange)}
            className="min-w-24"
          />
        }
        buildOption={(sortOrder) => perfOption(data.perfP50, data.perfP95, sortOrder)}
      />
    );
  }
  if (id === "chart-web-vitals") {
    const hasData = data.webVitalP50.length > 0 || data.webVitalP95.length > 0;
    return (
      <SortableChartCard
        title="官网 Web Vitals"
        layoutEditable={layoutEditable}
        {...cardState(args, ["webVitalP50", "webVitalP95"], hasData)}
        buildOption={(sortOrder) => webVitalsOption(data.webVitalP50, data.webVitalP95, sortOrder)}
        footer={<WebVitalsGuide />}
      />
    );
  }
  if (id === "chart-shell-versions") {
    const option = data.shellVersions
      ? shellSharePieOption(data.shellVersions.shellTotals, data.shellVersions.totalDeviceCount)
      : null;
    return (
      <ChartCard
        title="壳版本分布"
        empty={!option}
        emptyText="暂无壳版本上报"
        layoutEditable={layoutEditable}
        {...cardState(args, ["shellVersions"], option !== null)}
        extra={
          <Select
            size="small"
            value={args.shellRange}
            options={SHELL_RANGE_OPTIONS}
            onChange={(value) => args.onShellRangeChange(value as ShellVersionRange)}
            className="min-w-24"
          />
        }
      >
        {option ? (
          <div className="flex h-full min-h-0 flex-col">
            <div className="min-h-[140px] flex-1">
              <EchartsBlock option={option} />
            </div>
            <p className="mt-1 text-[12px] text-muted">{shellTotalsHint(data.shellVersions)}</p>
          </div>
        ) : null}
      </ChartCard>
    );
  }
  if (id === "table-shell-versions") {
    return (
      <ChartCard
        title="壳版本明细"
        empty={false}
        layoutEditable={layoutEditable}
        {...cardState(args, ["shellVersions"], data.shellVersions !== null)}
        extra={<span className="text-[12px] text-muted">按用户去重</span>}
      >
        <ShellVersionsTable
          data={data.shellVersions}
          loading={args.pending.shellVersions === true}
        />
      </ChartCard>
    );
  }
  return (
    <ChartCard
      title="错误捕获"
      empty={false}
      layoutEditable={layoutEditable}
      {...cardState(args, ["crashes"], data.crashes !== null)}
    >
      <CrashesTable
        data={data.crashes}
        loading={args.pending.crashes === true}
        onPageChange={args.onCrashPageChange}
      />
    </ChartCard>
  );
}
