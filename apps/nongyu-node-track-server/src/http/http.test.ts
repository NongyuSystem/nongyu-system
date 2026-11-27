import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Fastify from "fastify";
import { SignJWT } from "jose";
import { afterEach, describe, expect, it } from "vitest";
import pino from "pino";
import { Jobs } from "../aggregate/jobs.js";
import type { Config } from "../config/env.js";
import { registerRoutes } from "../http/routes.js";
import { Writer } from "../ingest/writer.js";
import { openStore } from "../store/sqlite/db.js";
import { Syncer } from "../usersync/index.js";

const secret = "test-jwt-secret-at-least-32-bytes!!";
const internal = "internal-token-test";

async function makeApp() {
  const dir = mkdtempSync(join(tmpdir(), "ny-track-"));
  const store = openStore(join(dir, "track.db"));
  const log = pino({ level: "silent" });
  const syncer = new Syncer("http://127.0.0.1:9", "x", log);
  const writer = new Writer(store, syncer, 128);
  const jobs = new Jobs(store, log);
  const cfg: Config = {
    httpAddr: "127.0.0.1:0",
    dbPath: join(dir, "track.db"),
    jwtSecret: secret,
    internalToken: internal,
    nodeInternalBaseUrl: "http://127.0.0.1:9",
    nodeInternalToken: "x",
    presenceOfflineAfterMs: 600_000,
    writeQueueSize: 128,
    bodyLimitBytes: 1 << 20,
    userRatePerMin: 10_000,
    ipRatePerMin: 10_000,
    webSiteKey: "web-site-key-test",
  };
  const app = Fastify({ logger: false, bodyLimit: cfg.bodyLimitBytes });
  await registerRoutes(app, { cfg, store, writer, syncer, jobs });
  await app.ready();
  return { app, store, writer, syncer, dir };
}

async function appJwt(uid = 1): Promise<string> {
  return new SignJWT({ uid, typ: "app", studentNo: "S1" })
    .setProtectedHeader({ alg: "HS256" })
    .setExpirationTime("1h")
    .sign(new TextEncoder().encode(secret));
}

describe("http basic", () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length) {
      await cleanups.pop()!();
    }
  });

  it("health ok", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });
    const res = await ctx.app.inject({ method: "GET", url: "/health" });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, data: { status: "up", db: "ok" } });
  });

  it("ingest accepts and duplicates", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });
    const token = await appJwt();
    const event = {
      event_id: "550e8400-e29b-41d4-a716-446655440099",
      event_type: "app_open",
      event_name: "launch",
      session_id: "s1",
      app_version: "1.0.0",
      platform: "android",
      client_ts_ms: Date.now(),
    };
    const r1 = await ctx.app.inject({
      method: "POST",
      url: "/v1/track/events",
      headers: { authorization: `Bearer ${token}` },
      payload: { events: [event] },
    });
    expect(r1.statusCode).toBe(200);
    expect(r1.json().data.accepted).toBe(1);

    const r2 = await ctx.app.inject({
      method: "POST",
      url: "/v1/track/events",
      headers: { authorization: `Bearer ${token}` },
      payload: { events: [event] },
    });
    expect(r2.statusCode).toBe(200);
    expect(r2.json().data.duplicated).toBe(1);
  });

  it("internal skip presence still writes", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });
    const res = await ctx.app.inject({
      method: "POST",
      url: "/v1/internal/events",
      headers: { "x-internal-token": internal },
      payload: {
        user_id: 42,
        events: [
          {
            event_id: "550e8400-e29b-41d4-a716-446655440088",
            event_type: "llm_proxy_fail",
            event_name: "50210",
          },
        ],
      },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().data.accepted).toBe(1);
    const n = ctx.store.db.prepare(`SELECT COUNT(*) AS n FROM user_presence`).get() as {
      n: number;
    };
    expect(n.n).toBe(0);
  });

  it("web ingest accepts allowlisted events", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });
    const event = {
      event_id: "550e8400-e29b-41d4-a716-446655440077",
      event_type: "screen_view",
      event_name: "web_home",
      session_id: "web-s1",
      app_version: "web-site",
      platform: "web",
      client_ts_ms: Date.now(),
    };
    const ok = await ctx.app.inject({
      method: "POST",
      url: "/v1/track/web/events",
      headers: { "x-site-key": "web-site-key-test" },
      payload: { events: [event] },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().data.accepted).toBe(1);

    const badKey = await ctx.app.inject({
      method: "POST",
      url: "/v1/track/web/events",
      headers: { "x-site-key": "wrong" },
      payload: { events: [event] },
    });
    expect(badKey.statusCode).toBe(401);

    const notAllowed = await ctx.app.inject({
      method: "POST",
      url: "/v1/track/web/events",
      headers: { "x-site-key": "web-site-key-test" },
      payload: {
        events: [
          {
            ...event,
            event_id: "550e8400-e29b-41d4-a716-446655440066",
            event_type: "app_open",
            event_name: "launch",
          },
        ],
      },
    });
    expect(notAllowed.statusCode).toBe(200);
    expect(notAllowed.json().data.accepted).toBe(0);
    expect(notAllowed.json().data.rejected).toBe(1);
  });

  it("dims perf range validates and aggregates", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });

    const insert = (id: string, date: string, ms: number) => {
      ctx.store.db
        .prepare(
          `INSERT INTO events (
  event_id, user_id, student_no, event_type, event_name, app_version, platform,
  device_brand, session_id, duration_ms, props_json, client_ts_ms, received_at_ms, stat_date
) VALUES (?, 1, 'S1', 'perf', 'course_week_first_paint', '1.0', 'android', 'x', 's', ?, '', ?, ?, ?)`,
        )
        .run(id, ms, Date.now(), Date.now(), date);
    };
    insert("d1", "2026-09-01", 100);
    insert("d2", "2026-09-01", 200);
    insert("d3", "2026-09-02", 300);

    const badMetric = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/metrics/dims?metric=screen_views&from=2026-09-01&to=2026-09-02",
      headers: { "x-internal-token": internal },
    });
    expect(badMetric.statusCode).toBe(400);

    const tooWide = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/metrics/dims?metric=perf_p50&from=2026-08-01&to=2026-09-02",
      headers: { "x-internal-token": internal },
    });
    expect(tooWide.statusCode).toBe(400);

    const ok = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/metrics/dims?metric=perf_p50&from=2026-09-01&to=2026-09-02",
      headers: { "x-internal-token": internal },
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json().data as {
      from: string;
      to: string;
      items: Array<{ dim_value: string; metric_value: number }>;
    };
    expect(body.from).toBe("2026-09-01");
    expect(body.to).toBe("2026-09-02");
    expect(body.items[0]?.dim_value).toBe("course_week_first_paint");
    expect(body.items[0]?.metric_value).toBe(200);
  });

  it("shell-versions 按用户最近一次版本互斥归组", async () => {
    const ctx = await makeApp();
    cleanups.push(async () => {
      await ctx.app.close();
      ctx.writer.stop();
      await ctx.syncer.stop();
      ctx.store.close();
      rmSync(ctx.dir, { recursive: true, force: true });
    });

    const insert = (
      id: string,
      userId: number | null,
      appVersion: string | null,
      platform: string | null,
      receivedAtMs: number,
      date = "2026-09-01",
    ) => {
      ctx.store.db
        .prepare(
          `INSERT INTO events (
  event_id, user_id, student_no, event_type, event_name, app_version, platform,
  device_brand, session_id, duration_ms, props_json, client_ts_ms, received_at_ms, stat_date
) VALUES (?, ?, 'S1', 'app_open', 'cold_start', ?, ?, 'x', 's', NULL, '', ?, ?, ?)`,
        )
        .run(id, userId, appVersion, platform, receivedAtMs, receivedAtMs, date);
    };
    // 用户 1 窗口内先 4.0.4 后 5.1.0 → 只算新壳一次
    insert("v1", 1, "4.0.4", "android", 1_000);
    insert("v2", 1, "5.1.0", "android", 2_000);
    // 用户 2 老壳；用户 3 无版本（排除）；用户 4 新壳 iOS
    insert("v3", 2, "4.0.4", "android", 1_500);
    insert("v4", 3, null, "android", 1_200);
    insert("v5", 4, "5.1.0", "ios", 1_800);

    const ok = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/shell-versions?from=2026-09-01&to=2026-09-07",
      headers: { "x-internal-token": internal },
    });
    expect(ok.statusCode).toBe(200);
    const body = ok.json().data as {
      items: Array<{ app_version: string; platform: string; user_count: number }>;
    };
    const total = body.items.reduce((sum, row) => sum + row.user_count, 0);
    expect(total).toBe(3);
    const iosModern = body.items.find(
      (row) => row.app_version === "5.1.0" && row.platform === "ios",
    );
    expect(iosModern).toMatchObject({ user_count: 1 });
    expect(body.items.find((row) => row.app_version === "4.0.4")).toMatchObject({
      platform: "android",
      user_count: 1,
    });
    // 用户 1 已升到 5.1.0，不应再计入 4.0.4
    expect(body.items.filter((row) => row.app_version === "4.0.4")).toHaveLength(1);

    const tooWide = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/shell-versions?from=2026-01-01&to=2026-03-01",
      headers: { "x-internal-token": internal },
    });
    expect(tooWide.statusCode).toBe(400);

    const noToken = await ctx.app.inject({
      method: "GET",
      url: "/v1/admin/shell-versions?from=2026-09-01&to=2026-09-01",
    });
    expect(noToken.statusCode).toBe(403);
  });
});
