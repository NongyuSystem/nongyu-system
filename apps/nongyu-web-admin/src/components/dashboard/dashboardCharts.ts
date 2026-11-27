import type { EChartsOption } from "echarts";
import type {
  DistKeyCount,
  ShellKind,
  ShellVersionTotal,
  TrackDimItem,
  TrackTrend,
  UserGrowth,
  ActiveDaysRankingItem,
} from "../../types/dashboard";
import { formatRnRouteLabel } from "../../lib/rnRouteLabels";
import { webVitalChartLabel, webVitalTooltipLine } from "./webVitalsMeta";

export const CHART_COLORS = ["#0A7C59", "#2E7D6E", "#8FBF9B", "#D4E9DF", "#5A9A86", "#A8C9B8"];

/** 大屏分类图数值排序；默认降序。 */
export type ChartSortOrder = "asc" | "desc";

const TOOLTIP = {
  backgroundColor: "rgba(255,255,255,0.92)",
  borderColor: "#CFE3DA",
  borderRadius: 12,
  extraCssText: "backdrop-filter:blur(10px);box-shadow:0 12px 32px -20px rgb(15 23 42 / 0.25);",
  textStyle: { color: "#1F2937" },
};

const GENDER_LABEL: Record<string, string> = {
  male: "男",
  female: "女",
  unknown: "未知",
};

export function labelDistKey(key: string): string {
  if (key === "true") return "是";
  if (key === "false") return "否";
  return GENDER_LABEL[key] ?? (key === "unknown" || key === "" ? "未知" : key);
}

function emptyGuard(count: number): boolean {
  return count === 0;
}

function cmpNum(a: number, b: number, order: ChartSortOrder): number {
  return order === "desc" ? b - a : a - b;
}

/** 分布行按 count 排序 */
export function sortDistRows(rows: DistKeyCount[], order: ChartSortOrder = "desc"): DistKeyCount[] {
  return rows.toSorted((a, b) => cmpNum(a.count, b.count, order));
}

/** Track 维度按 metricValue 排序 */
export function sortDimItems(
  items: TrackDimItem[],
  order: ChartSortOrder = "desc",
): TrackDimItem[] {
  return items.toSorted((a, b) => cmpNum(a.metricValue, b.metricValue, order));
}

/**
 * 横向柱 y 轴：类目数组第 0 项在底部。
 * 排序后 reverse，使「排序第一」的项靠近顶部。
 */
function forHorizontalBars<T>(sorted: T[]): T[] {
  return sorted.toReversed();
}

export function pieOption(
  rows: DistKeyCount[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  if (!rows || emptyGuard(rows.length)) return null;
  const sorted = sortDistRows(rows, sortOrder);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "item" },
    series: [
      {
        type: "pie",
        radius: ["46%", "72%"],
        avoidLabelOverlap: true,
        itemStyle: { borderRadius: 8, borderColor: "#fff", borderWidth: 2 },
        label: { color: "#424945", fontSize: 11 },
        data: sorted.map((row) => ({ name: labelDistKey(row.key), value: row.count })),
      },
    ],
  };
}

export function barOption(
  rows: DistKeyCount[] | null | undefined,
  horizontal = false,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  if (!rows || rows.length === 0) return null;
  const sorted = sortDistRows(rows, sortOrder);
  const display = horizontal ? forHorizontalBars(sorted) : sorted;
  const names = display.map((row) => labelDistKey(row.key));
  const values = display.map((row) => row.count);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: horizontal ? 88 : 24, right: 16, top: 16, bottom: 32, containLabel: !horizontal },
    xAxis: horizontal
      ? {
          type: "value",
          axisLabel: { color: "#424945" },
          splitLine: { lineStyle: { color: "#F1F5F9" } },
        }
      : {
          type: "category",
          data: names,
          axisLabel: { color: "#424945", rotate: names.length > 6 ? 30 : 0 },
        },
    yAxis: horizontal
      ? {
          type: "category",
          data: names,
          axisLabel: { color: "#424945", width: 80, overflow: "truncate" },
        }
      : {
          type: "value",
          axisLabel: { color: "#424945" },
          splitLine: { lineStyle: { color: "#F1F5F9" } },
        },
    series: [
      {
        type: "bar",
        data: values,
        barMaxWidth: 28,
        itemStyle: { borderRadius: horizontal ? [0, 8, 8, 0] : [8, 8, 0, 0] },
      },
    ],
  };
}

/** 页面使用次数：类目为 RN 路由展示名 */
export function dimBarOption(
  items: TrackDimItem[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  if (!items || items.length === 0) return null;
  const display = forHorizontalBars(sortDimItems(items, sortOrder));
  const names = display.map((item) => formatRnRouteLabel(item.dimValue));
  const values = display.map((item) => item.metricValue);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: 120, right: 16, top: 16, bottom: 32, containLabel: true },
    xAxis: {
      type: "value",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    yAxis: {
      type: "category",
      data: names,
      axisLabel: { color: "#424945", width: 110, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        data: values,
        barMaxWidth: 28,
        itemStyle: { borderRadius: [0, 8, 8, 0] },
      },
    ],
  };
}

/** 按钮点击分布：类目为稳定 event_name，不做路由映射 */
export function buttonClicksBarOption(
  items: TrackDimItem[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  if (!items || items.length === 0) return null;
  const display = forHorizontalBars(sortDimItems(items, sortOrder));
  const names = display.map((item) => item.dimValue);
  const values = display.map((item) => item.metricValue);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: 140, right: 16, top: 16, bottom: 32, containLabel: true },
    xAxis: {
      type: "value",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    yAxis: {
      type: "category",
      data: names,
      axisLabel: { color: "#424945", width: 130, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        data: values,
        barMaxWidth: 28,
        itemStyle: { borderRadius: [0, 8, 8, 0] },
      },
    ],
  };
}

/**
 * 页均停留：metric_value 为 ms，展示为秒（1 位小数）
 */
export function dwellBarOption(
  items: TrackDimItem[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  if (!items || items.length === 0) return null;
  const display = forHorizontalBars(sortDimItems(items, sortOrder));
  const names = display.map((item) => formatRnRouteLabel(item.dimValue));
  const values = display.map((item) => Math.round((item.metricValue / 1000) * 10) / 10);
  return {
    color: CHART_COLORS,
    tooltip: {
      ...TOOLTIP,
      trigger: "axis",
      valueFormatter: (value) => `平均停留 ${String(value)}s`,
    },
    grid: { left: 120, right: 16, top: 16, bottom: 32, containLabel: true },
    xAxis: {
      type: "value",
      name: "秒",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    yAxis: {
      type: "category",
      data: names,
      axisLabel: { color: "#424945", width: 110, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        data: values,
        barMaxWidth: 28,
        itemStyle: { borderRadius: [0, 8, 8, 0] },
      },
    ],
  };
}

export function growthOption(growth: UserGrowth | null | undefined): EChartsOption | null {
  if (!growth?.points || growth.points.length === 0) return null;
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: 16, right: 16, top: 24, bottom: 24, containLabel: true },
    xAxis: {
      type: "category",
      data: growth.points.map((p) => p.date.slice(5)),
      axisLabel: { color: "#424945" },
      boundaryGap: false,
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    series: [
      {
        type: "line",
        smooth: true,
        data: growth.points.map((p) => p.newUsers),
        areaStyle: { color: "rgba(16,185,129,0.12)" },
        symbol: "circle",
        symbolSize: 6,
      },
    ],
  };
}

/** Track 日趋势折线（DAU / online_peak）；无点或全 0 时返回 null →「暂无数据」 */
export function trackTrendOption(trend: TrackTrend | null | undefined): EChartsOption | null {
  if (!trend?.points || trend.points.length === 0) return null;
  if (trend.points.every((p) => p.value === 0)) return null;
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: 16, right: 16, top: 24, bottom: 24, containLabel: true },
    xAxis: {
      type: "category",
      data: trend.points.map((p) => p.date.slice(5)),
      axisLabel: { color: "#424945" },
      boundaryGap: false,
    },
    yAxis: {
      type: "value",
      minInterval: 1,
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    series: [
      {
        type: "line",
        smooth: true,
        data: trend.points.map((p) => p.value),
        areaStyle: { color: "rgba(16,185,129,0.12)" },
        symbol: "circle",
        symbolSize: 6,
      },
    ],
  };
}

function sortPerfNames(
  names: string[],
  p50Map: Map<string, number>,
  p95Map: Map<string, number>,
  sortOrder: ChartSortOrder,
): string[] {
  return names.toSorted((a, b) => {
    const scoreA = p95Map.get(a) ?? p50Map.get(a) ?? 0;
    const scoreB = p95Map.get(b) ?? p50Map.get(b) ?? 0;
    return cmpNum(scoreA, scoreB, sortOrder);
  });
}

export function perfOption(
  p50: TrackDimItem[] | null | undefined,
  p95: TrackDimItem[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  const safeP50 = p50 ?? [];
  const safeP95 = p95 ?? [];
  const rawNames = [...new Set([...safeP50, ...safeP95].map((item) => item.dimValue))].slice(0, 20);
  if (rawNames.length === 0) return null;
  const p50Map = new Map(safeP50.map((item) => [item.dimValue, item.metricValue]));
  const p95Map = new Map(safeP95.map((item) => [item.dimValue, item.metricValue]));
  const names = sortPerfNames(rawNames, p50Map, p95Map, sortOrder);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    legend: { data: ["p50", "p95"], bottom: 0, textStyle: { color: "#424945" } },
    grid: { left: 16, right: 16, top: 16, bottom: 36, containLabel: true },
    xAxis: {
      type: "category",
      data: names,
      axisLabel: { color: "#424945", rotate: 20, width: 80, overflow: "truncate" },
    },
    yAxis: {
      type: "value",
      name: "ms",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    series: [
      {
        name: "p50",
        type: "bar",
        data: names.map((name) => p50Map.get(name) ?? 0),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [8, 8, 0, 0] },
      },
      {
        name: "p95",
        type: "bar",
        data: names.map((name) => p95Map.get(name) ?? 0),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [8, 8, 0, 0] },
      },
    ],
  };
}

/** 官网 CWV：纵轴为 ms；CLS 为 score×1000；坐标轴与 tooltip 使用中文可读标签 */
export function webVitalsOption(
  p50: TrackDimItem[] | null | undefined,
  p95: TrackDimItem[] | null | undefined,
  sortOrder: ChartSortOrder = "desc",
): EChartsOption | null {
  const safeP50 = p50 ?? [];
  const safeP95 = p95 ?? [];
  const rawNames = [...new Set([...safeP50, ...safeP95].map((item) => item.dimValue))].slice(0, 20);
  if (rawNames.length === 0) return null;
  const p50Map = new Map(safeP50.map((item) => [item.dimValue, item.metricValue]));
  const p95Map = new Map(safeP95.map((item) => [item.dimValue, item.metricValue]));
  const names = sortPerfNames(rawNames, p50Map, p95Map, sortOrder);
  const labels = names.map((name) => webVitalChartLabel(name));
  return {
    color: CHART_COLORS,
    tooltip: {
      ...TOOLTIP,
      trigger: "axis",
      formatter(params: unknown) {
        const rows = Array.isArray(params) ? params : [params];
        const idx = typeof rows[0]?.dataIndex === "number" ? rows[0].dataIndex : 0;
        const key = names[idx] ?? "";
        const lines = rows.map((row) => {
          const series = String(row.seriesName ?? "") as "p50" | "p95";
          const val = typeof row.value === "number" ? row.value : Number(row.value ?? 0);
          return webVitalTooltipLine(key, series, val);
        });
        return lines.join("<br/>");
      },
    },
    legend: { data: ["p50（典型）", "p95（最差5%）"], bottom: 0, textStyle: { color: "#424945" } },
    grid: { left: 16, right: 16, top: 16, bottom: 48, containLabel: true },
    xAxis: {
      type: "category",
      data: labels,
      axisLabel: { color: "#424945", rotate: 18, width: 96, overflow: "truncate", interval: 0 },
    },
    yAxis: {
      type: "value",
      name: "ms / CLS×1000",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    series: [
      {
        name: "p50（典型）",
        type: "bar",
        data: names.map((name) => p50Map.get(name) ?? 0),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [8, 8, 0, 0] },
      },
      {
        name: "p95（最差5%）",
        type: "bar",
        data: names.map((name) => p95Map.get(name) ?? 0),
        barMaxWidth: 18,
        itemStyle: { borderRadius: [8, 8, 0, 0] },
      },
    ],
  };
}

/** 壳分组中文名；新壳 = 5.x 自研 OTA 壳，老壳 = 4.x Pushy 壳 */
export const SHELL_LABEL: Record<ShellKind, string> = {
  modern: "新壳",
  legacy: "老壳",
  unknown: "未知版本",
};

/** 壳分组专属色：均取自大屏既有色板，不新增色 */
const SHELL_COLOR: Record<ShellKind, string> = {
  modern: CHART_COLORS[0],
  legacy: CHART_COLORS[2],
  unknown: CHART_COLORS[3],
};

/**
 * 壳版本分布环形图：按「新壳 / 老壳 / 未知」三片聚合，图例带人数与占比。
 * 多版本在同一壳内合并，逐个版本明细见「壳版本明细」表卡。
 */
export function shellSharePieOption(
  totals: ShellVersionTotal[] | null | undefined,
  totalDeviceCount: number,
): EChartsOption | null {
  if (!totals || totals.length === 0 || totalDeviceCount <= 0) return null;
  const data = totals.map((row) => ({
    name: SHELL_LABEL[row.shell],
    value: row.deviceCount,
    itemStyle: { color: SHELL_COLOR[row.shell] },
  }));
  return {
    color: CHART_COLORS,
    tooltip: {
      ...TOOLTIP,
      trigger: "item",
      formatter: (params: unknown) => {
        const row = Array.isArray(params) ? params[0] : params;
        const name = String(row?.name ?? "");
        const value = typeof row?.value === "number" ? row.value : Number(row?.value ?? 0);
        const percent = typeof row?.percent === "number" ? row.percent : 0;
        return `${name}<br/>用户 ${value} 人 · 占比 ${percent}%`;
      },
    },
    legend: { bottom: 0, textStyle: { color: "#424945" }, itemWidth: 10, itemHeight: 10 },
    series: [
      {
        type: "pie",
        radius: ["52%", "74%"],
        center: ["50%", "42%"],
        avoidLabelOverlap: true,
        itemStyle: { borderRadius: 8, borderColor: "#fff", borderWidth: 2 },
        label: {
          color: "#424945",
          fontSize: 11,
          formatter: (params: unknown) => {
            const row = Array.isArray(params) ? params[0] : params;
            const percent = typeof row?.percent === "number" ? row.percent : 0;
            return `${String(row?.name ?? "")} ${percent}%`;
          },
        },
        labelLine: { length: 8, length2: 8 },
        data,
      },
    ],
  };
}

/** 用户累计活跃排行：类目为「姓名（学号）」；list 已由服务端按升降序排好 */
export function activeDaysRankingOption(
  list: ActiveDaysRankingItem[] | null | undefined,
): EChartsOption | null {
  if (!list || list.length === 0) return null;
  const display = forHorizontalBars(list);
  const names = display.map((item) => `${item.name}（${item.studentNo}）`);
  const values = display.map((item) => item.activeDays);
  return {
    color: CHART_COLORS,
    tooltip: { ...TOOLTIP, trigger: "axis" },
    grid: { left: 140, right: 16, top: 16, bottom: 32, containLabel: true },
    xAxis: {
      type: "value",
      name: "天",
      axisLabel: { color: "#424945" },
      splitLine: { lineStyle: { color: "#F1F5F9" } },
    },
    yAxis: {
      type: "category",
      data: names,
      axisLabel: { color: "#424945", width: 128, overflow: "truncate" },
    },
    series: [
      {
        type: "bar",
        data: values,
        barMaxWidth: 22,
        itemStyle: { borderRadius: [0, 8, 8, 0] },
      },
    ],
  };
}
