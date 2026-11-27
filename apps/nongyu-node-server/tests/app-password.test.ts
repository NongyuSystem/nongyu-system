import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { api, cleanupTestDb, ensureMigrated, registerAppUser, truncateAll } from "./helpers.js";

/**
 * 农屿密码（v5 项一 1-c）
 *
 * 覆盖：可用门槛、强度校验、旧密码/统一认证双路校验、变更后其它会话失效。
 */
beforeAll(async () => {
  await ensureMigrated();
});

beforeEach(async () => {
  await truncateAll();
});

describe("POST /api/app/auth/login-password", () => {
  it("库内没有该学号时返回 APP_LOGIN_UNAVAILABLE，且不暴露'是否存在'", async () => {
    const res = await api()
      .post("/api/app/auth/login-password")
      .send({ studentNo: "202399999", password: "Abcdef1!", deviceId: "device-a" })
      .expect(403);
    expect(res.body.code).toBe(40305);
    expect(res.body.message).toContain("统一认证");
  });

  it("已注册但未设置农屿密码时同样不可用", async () => {
    await registerAppUser({ studentNo: "202300001" });
    const res = await api()
      .post("/api/app/auth/login-password")
      .send({ studentNo: "202300001", password: "Abcdef1!", deviceId: "device-a" })
      .expect(403);
    expect(res.body.code).toBe(40305);
  });

  it("设置密码后可用学号 + 农屿密码登录，密码错误返回 40105", async () => {
    const { token } = await registerAppUser({ studentNo: "202300002" });

    const setRes = await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ newPassword: "Abcdef1!" })
      .expect(200);
    expect(setRes.body.data.isFirstSet).toBe(true);

    const okRes = await api()
      .post("/api/app/auth/login-password")
      .send({ studentNo: "202300002", password: "Abcdef1!", deviceId: "device-a" })
      .expect(200);
    expect(okRes.body.data.token).toBeTruthy();
    expect(okRes.body.data.user.hasAppPassword).toBe(true);

    const badRes = await api()
      .post("/api/app/auth/login-password")
      .send({ studentNo: "202300002", password: "WrongPass1!", deviceId: "device-a" })
      .expect(401);
    expect(badRes.body.code).toBe(40105);
  });
});

describe("POST /api/app/auth/password", () => {
  it("弱密码被拒（40307）", async () => {
    const { token } = await registerAppUser({ studentNo: "202300003" });
    const res = await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ newPassword: "abcdefg" })
      .expect(400);
    expect(res.body.code).toBe(40307);
  });

  it("密码不能包含学号", async () => {
    const { token } = await registerAppUser({ studentNo: "202300004" });
    const res = await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ newPassword: "Abc202300004!" })
      .expect(400);
    expect(res.body.code).toBe(40307);
  });

  it("已有密码后：不提供旧密码且非新近统一认证 → 40306；提供旧密码 → 成功", async () => {
    const { token } = await registerAppUser({ studentNo: "202300005" });
    await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ newPassword: "Abcdef1!" })
      .expect(200);

    // 旧 token 已被 token_version+1 作废，需要先重新登录拿新 token
    const relogin = await api()
      .post("/api/app/auth/login-password")
      .send({ studentNo: "202300005", password: "Abcdef1!", deviceId: "device-a" })
      .expect(200);
    const token2 = relogin.body.data.token as string;

    const noOld = await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token2}`)
      .send({ newPassword: "Abcdef2!" })
      .expect(403);
    expect(noOld.body.code).toBe(40306);

    const withOld = await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token2}`)
      .send({ newPassword: "Abcdef2!", oldPassword: "Abcdef1!" })
      .expect(200);
    expect(withOld.body.data.isFirstSet).toBe(false);
    expect(withOld.body.data.token).toBeTruthy();
  });

  it("变更密码后旧 token 失效（token_version 递增）", async () => {
    const { token } = await registerAppUser({ studentNo: "202300006" });
    await api()
      .post("/api/app/auth/login-password")
      .set("Authorization", `Bearer ${token}`)
      .send({})
      .expect(403);
    await api()
      .post("/api/app/auth/password")
      .set("Authorization", `Bearer ${token}`)
      .send({ newPassword: "Abcdef1!" })
      .expect(200);
    // 旧 token 继续可用会说明没有作废旧会话
    const meRes = await api().get("/api/app/auth/me").set("Authorization", `Bearer ${token}`);
    expect(meRes.status).toBe(401);
  });
});

afterAll(async () => {
  await cleanupTestDb();
});
