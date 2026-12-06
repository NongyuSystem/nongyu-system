import type { Logger } from "pino";
import { addDays, shanghaiHourMinute, statDate, yesterday } from "../bizday.js";
import type { Store } from "../store/sqlite/db.js";
import {
  avgScreenDwell,
  bumpPeak,
  countByName,
  countByType,
  countDistinctDAU,
  countScreenEnters,
  datesWithMetric,
  minEventStatDate,
  percentile,
  perfDurations,
  purgeEvents,
  recordJob,
  replaceDims,
  upsertMetric,
} from "../store/sqlite/metrics.js";
import { countOnline } from "../store/sqlite/presence.js";

/** 启动回填最多追溯的天数（超出事件 purge 保留期的历史无法恢复）。 */
const BACKFILL_MAX_DAYS = 90;

export class Jobs {
  private stopped = false;
  private loopPromise: Promise<void> | null = null;
  /** 最近一次执行每日聚合的业务日（YYYY-MM-DD）；按日去重，避免同一天重复跑。 */
  private lastAggDate = "";
  /** 最近一次执行事件清理的业务日（YYYY-MM-DD）。 */
  private lastPurgeDate = "";
  now: () => Date = () => new Date();

  constructor(
    private store: Store,
    private log: Logger,
  ) {}

  start(): void {
    this.loopPromise = this.loop();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.loopPromise) await this.loopPromise;
  }

  private async loop(): Promise<void> {
    // 先让 HTTP 完成 listen（健康检查窗口有限），回填在后台延迟执行
    await sleep(5_000);
    void this.startupBackfill();
    while (!this.stopped) {
      await sleep(30_000);
      if (this.stopped) break;
      this.tick();
    }
  }

  /**
   * 启动回填：补齐事件保留期内缺失的日聚合（停机/漏跑导致的缺口）。
   * 跳过已有 dau 聚合行的日期，避免用 purge 后的残缺事件覆盖历史真值；
   * 逐日让出事件循环，避免阻塞 HTTP。
   */
  private async startupBackfill(): Promise<void> {
    const today = statDate(this.now());
    let from = "";
    try {
      const minEvent = minEventStatDate(this.store);
      if (!minEvent) return;
      const floor = addDays(today, -BACKFILL_MAX_DAYS);
      from = minEvent > floor ? minEvent : floor;
      const have = datesWithMetric(this.store, "dau");
      for (let d = from; d < today; d = addDays(d, 1)) {
        if (this.stopped) return;
        if (have.has(d)) continue;
        try {
          this.runAggregate(d);
          this.log.info({ date: d }, "startup backfill aggregated");
        } catch (err) {
          this.log.error({ err, date: d }, "startup backfill aggregate failed");
        }
        await sleep(0);
      }
    } catch (err) {
      this.log.error({ err, from }, "startup backfill failed");
    }
  }

  private tick(): void {
    const now = this.now();
    const { hour, minute } = shanghaiHourMinute(now);
    const todayKey = statDate(now);

    // 按业务日去重：minuteOfDay 每天重复，曾导致每日聚合/清理每进程生命周期只跑一次
    if (hour === 0 && minute === 10 && this.lastAggDate !== todayKey) {
      this.lastAggDate = todayKey;
      const date = yesterday(now);
      try {
        this.runAggregate(date);
      } catch (err) {
        this.log.error({ err, date }, "scheduled aggregate failed");
      }
    }
    if (hour === 3 && minute === 0 && this.lastPurgeDate !== todayKey) {
      this.lastPurgeDate = todayKey;
      try {
        this.runPurge();
      } catch (err) {
        this.log.error({ err }, "scheduled purge failed");
      }
    }

    try {
      const n = countOnline(this.store);
      bumpPeak(this.store, statDate(now), n, now.getTime());
    } catch (err) {
      this.log.warn({ err }, "online peak bump failed");
    }
  }

  runAggregate(date: string): { status: string } {
    const key = `stat_date=${date}`;
    const nowMs = this.now().getTime();
    try {
      this.store.withWriteTx(() => {
        const appOnly = { excludePlatform: "web" as const };
        const dau = countDistinctDAU(this.store, date);
        const appOpen = countByType(this.store, date, "app_open");
        const screensAll = countByType(this.store, date, "screen_view");
        const webScreens = countByType(this.store, date, "screen_view", "web");
        const screens = screensAll - webScreens;
        const clicks = countByType(this.store, date, "button_click");
        const crashes = countByType(this.store, date, "crash");
        upsertMetric(this.store, date, "dau", dau, nowMs);
        upsertMetric(this.store, date, "app_open_count", appOpen, nowMs);
        upsertMetric(this.store, date, "screen_view_count", screens, nowMs);
        upsertMetric(this.store, date, "button_click_count", clicks, nowMs);
        upsertMetric(this.store, date, "crash_count", crashes, nowMs);

        replaceDims(
          this.store,
          date,
          "screen_views",
          nowMs,
          countScreenEnters(this.store, date, appOnly),
        );
        replaceDims(
          this.store,
          date,
          "screen_dwell_avg",
          nowMs,
          avgScreenDwell(this.store, date, appOnly),
        );
        replaceDims(
          this.store,
          date,
          "button_clicks",
          nowMs,
          countByName(this.store, date, "button_click", appOnly),
        );

        const perf = perfDurations(this.store, date, appOnly);
        const p50: Array<{ dimKey: string; dimValue: string; metricValue: number }> = [];
        const p95: Array<{ dimKey: string; dimValue: string; metricValue: number }> = [];
        for (const [name, vals] of perf) {
          const sorted = [...vals].sort((a, b) => a - b);
          p50.push({ dimKey: "name", dimValue: name, metricValue: percentile(sorted, 50) });
          p95.push({ dimKey: "name", dimValue: name, metricValue: percentile(sorted, 95) });
        }
        replaceDims(this.store, date, "perf_p50", nowMs, p50);
        replaceDims(this.store, date, "perf_p95", nowMs, p95);
      });
      recordJob(this.store, "aggregate_daily", key, "success", nowMs, "");
      return { status: "success" };
    } catch (err) {
      const detail = JSON.stringify({ error: err instanceof Error ? err.message : String(err) });
      try {
        recordJob(this.store, "aggregate_daily", key, "failed", nowMs, detail);
      } catch {
        /* ignore */
      }
      throw err;
    }
  }

  runPurge(): { deleted: number } {
    const cutoff = this.now().getTime() - 30 * 24 * 60 * 60 * 1000;
    const nowMs = this.now().getTime();
    const key = `at=${nowMs}`;
    try {
      const n = purgeEvents(this.store, cutoff);
      recordJob(this.store, "purge_events", key, "success", nowMs, JSON.stringify({ deleted: n }));
      return { deleted: n };
    } catch (err) {
      const detail = JSON.stringify({ error: err instanceof Error ? err.message : String(err) });
      try {
        recordJob(this.store, "purge_events", key, "failed", nowMs, detail);
      } catch {
        /* ignore */
      }
      throw err;
    }
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}
