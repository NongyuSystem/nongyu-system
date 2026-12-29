import { QueryClient } from "@tanstack/react-query";
import { getPersonalInfo } from "nongyu-tool-jiaowu";
import { toast } from "@/components/ui/toast";
import { appAuthLogin, appAuthLogout } from "@/api/appAuth";
import { parseAppUserRole } from "@/api/parseAppUserRole";
import { clearAgentConfig } from "@/storage/agentConfig";
import { clearCredentials, loadCredentials, saveCredentials } from "@/storage/secureCredentials";
import { clearSessionSnapshot, clearAiTipMuted, saveSessionSnapshot } from "@/storage/mmkv";
import { trackClick, shutdownForLogout } from "@/modules/telemetry";
import { loadCourses } from "@/modules/course/data/courseRepository";
import { clearLocalCourses } from "@/modules/course/data/courseLocalStore";
import { clearLocalCourseExt } from "@/modules/course/data/courseExtRepository";
import { clearPersistedCourseBackground } from "@/modules/course/data/courseBackground";
import { useCourseUiStore } from "@/modules/course/store/courseUiStore";
import { clearWidgetSchedule } from "@/modules/course/widget/writeWidgetSchedule";
import { useSessionStore } from "@/stores/session";
import { personalInfoToSessionProfile } from "@/modules/jiaowu/auth/personalInfoMap";
import { clearAllJiaowuCache } from "@/modules/jiaowu/data/jiaowuCacheStore";
import { invalidateNongyuAgent } from "@/agent/agent";
import { clearAgentChatSessions } from "@/agent/session";
import {
  bridgeJiaowuLoginByCas,
  bridgeJiaowuLoginByPhone,
  bridgeLoginWebVpnPortal,
  bridgeSetLoginData,
  clearJiaowuToolSession,
  persistCurrentAspCookie,
} from "./jiaowuSession";
import { clearJiaowuSessionExpired } from "@/modules/jiaowu/auth/sessionExpiredStore";
import { clearSecondToolSession } from "@/modules/second/auth/secondSession";
import { refreshSecondAuthFlag } from "@/modules/second/hooks/useSecondAuth";

export type PerformJiaowuLoginInput = {
  studentId: string;
  password: string;
  /** 用户看图输入的图形验证码 */
  captchaCode: string;
  /** 与验证码配套的 uuid（取图时获得） */
  captchaUuid: string;
  queryClient?: QueryClient;
};

export type PerformJiaowuLoginResult = {
  ok: boolean;
  message?: string;
  /** Node 登录是否成功（失败不影响本地教务会话） */
  nodeOk: boolean;
  /** 需要立刻换一张验证码（验证码错误/过期时置位） */
  needRefreshCaptcha?: boolean;
  /** WebVPN 门户已登录，但教务会话还要再输一次验证码 */
  needJiaowuCaptcha?: boolean;
};

/**
 * 完整登录流程：统一身份认证校验 → 档案 →（best-effort）Node → 持久化
 *
 * 教务系统自 2026-10-23 起取消首页账号密码登录，只能走统一身份认证（CAS）；
 * 每次登录都必须带一次用户输入的图形验证码，因此本流程无法在后台静默完成。
 */
export async function performJiaowuLogin(
  input: PerformJiaowuLoginInput,
): Promise<PerformJiaowuLoginResult> {
  const { studentId, password, captchaCode, captchaUuid, queryClient } = input;
  const trimmedId = studentId.trim();
  const trimmedPwd = password.trim();
  const trimmedCode = captchaCode.trim();

  if (!trimmedId || !trimmedPwd) {
    return { ok: false, message: "请输入学号和密码", nodeOk: false };
  }
  if (!trimmedCode) {
    return { ok: false, message: "请输入图形验证码", nodeOk: false };
  }

  const loginResult = await bridgeJiaowuLoginByCas({
    studentId: trimmedId,
    password: trimmedPwd,
    captchaCode: trimmedCode,
    captchaUuid,
  });
  if (!loginResult.success) {
    return {
      ok: false,
      message: loginResult.message || "教务登录失败",
      nodeOk: false,
      needRefreshCaptcha: loginResult.needRefreshCaptcha,
    };
  }

  return finalizeJiaowuLogin({
    studentId: trimmedId,
    password: trimmedPwd,
    savePassword: true,
    queryClient,
  });
}

/**
 * 登录收尾：拿档案 → 农场屿 Token → 持久化 → 预热课表。
 *
 * 账密（CAS）与手机短信两条路径最终都汇到这里，避免行为分叉。
 *
 * 注意：**不保存教务密码**，只落学号（见 storage/secureCredentials.ts 的说明）。
 */
async function finalizeJiaowuLogin(input: {
  studentId: string;
  /** 登录时用户输入的教务密码（手机验证码路径为空串） */
  password: string;
  /** 是否真的存下密码：只有"学号密码"登录才写非空值 */
  savePassword: boolean;
  queryClient?: QueryClient;
}): Promise<PerformJiaowuLoginResult> {
  const { studentId: trimmedId, password: trimmedPwd, savePassword, queryClient } = input;

  const personal = await getPersonalInfo();
  if (!personal.success || !personal.result) {
    return {
      ok: false,
      message:
        ("message" in personal && typeof personal.message === "string" && personal.message) ||
        "获取个人档案失败，请稍后重试",
      nodeOk: false,
    };
  }

  const info = personal.result;
  const profile = personalInfoToSessionProfile(info, trimmedId);

  if (!profile.name) {
    return {
      ok: false,
      message: "档案缺少姓名，无法完成登录",
      nodeOk: false,
    };
  }

  // Node 登录：失败仍可进入教务本地会话，但需提示具体原因便于联调
  let token: string | null = null;
  let role: 0 | 1 | 2 | null = null;
  let nodeOk = false;
  try {
    const auth = await appAuthLogin({
      studentNo: profile.studentId,
      name: profile.name,
      major: profile.major,
      college: profile.college,
      className: profile.className,
      grade: profile.grade,
      gender: profile.gender,
      campus: profile.campus,
    });
    token = auth.token;
    role = parseAppUserRole(auth.user);
    nodeOk = true;
  } catch (err) {
    const message = err instanceof Error ? err.message : "农屿服务未接通";
    toast.info("农屿 Token 未签发", {
      description: `${message}（本地教务会话仍可用）`,
    });
  }

  if (!profile.studentId) {
    return {
      ok: false,
      message: "未能从教务档案中获取学号，请改用学号密码方式登录",
      nodeOk: false,
    };
  }

  // 持久化顺序与迁移前（4.0.4）保持一致：**先落凭据与 Cookie，再写会话**。
  // 否则 saveCredentials 若抛错，界面已进入登录态但凭据未落盘 → 下次冷启动会被当成未登录。
  // 手机验证码登录不擦掉此前留存的密码：只有真的没存过才写空串
  let storedPassword = "";
  if (!savePassword) {
    const existing = await loadCredentials();
    storedPassword = existing && existing.studentId === profile.studentId ? existing.password : "";
  }
  await saveCredentials(profile.studentId, savePassword ? trimmedPwd : storedPassword);
  bridgeSetLoginData(profile.studentId, savePassword ? trimmedPwd : storedPassword);
  persistCurrentAspCookie();

  // 换号登录（未登出直接换账号）：旧学号的成绩 / 排名等属于个人数据，不能留在本机
  const previousStudentId = useSessionStore.getState().profile?.studentId;
  if (previousStudentId && previousStudentId !== profile.studentId) {
    clearAllJiaowuCache();
  }

  saveSessionSnapshot(JSON.stringify(profile), token, role);
  useSessionStore.getState().setSession({ profile, token, role });

  if (queryClient) {
    // 注意：教务数据只在「无缓存」或用户主动刷新时抓取，登录/重登成功**不**做全量重取。
    // 曾用 invalidateQueries(['jiaowu']) 让七个子页自动重拉，与手动刷新策略冲突，已移除。
    // 课表预热保留（loadCourses 本地优先，只有真的没有本地课表才打教务网）。
    void queryClient.prefetchQuery({
      queryKey: ["jiaowu", "course", profile.studentId],
      staleTime: Number.POSITIVE_INFINITY,
      queryFn: async () => {
        const res = await loadCourses(profile.studentId);
        if (!res.success) {
          throw new Error(res.message || "课表获取失败");
        }
        return res.courses;
      },
    });
  }

  return { ok: true, nodeOk };
}

/**
 * 登出：清凭据、Cookie、会话与教务 Query 缓存。
 * 用户可见清单见 `logoutClearSummary.ts`，改清理项时请同步更新。
 */
export async function performJiaowuLogout(queryClient?: QueryClient): Promise<void> {
  const token = useSessionStore.getState().token;
  const studentId = useSessionStore.getState().profile?.studentId;
  if (token) {
    try {
      trackClick("logout");
      await shutdownForLogout();
    } catch {
      // 埋点失败不得挡住登出
    }
    try {
      await appAuthLogout(token);
    } catch {
      // 网络失败仍清本地，避免卡在脏会话
    }
  }

  if (studentId) {
    clearLocalCourses(studentId);
    clearLocalCourseExt(studentId);
    clearAgentChatSessions(studentId);
  }
  // 教务七大子页的持久化缓存（含公开的通知/竞赛）一并清空，换号不残留上一账号数据
  clearAllJiaowuCache();

  await clearPersistedCourseBackground();
  useCourseUiStore.getState().setBackgroundUri(null);

  await clearCredentials();
  await clearAgentConfig();
  invalidateNongyuAgent();
  clearJiaowuToolSession();
  clearJiaowuSessionExpired();
  clearSecondToolSession();
  refreshSecondAuthFlag();
  clearSessionSnapshot();
  clearAiTipMuted();
  useSessionStore.getState().clearSession();
  await clearWidgetSchedule();
  if (queryClient) {
    queryClient.removeQueries({ queryKey: ["jiaowu"] });
    queryClient.removeQueries({ queryKey: ["second"] });
    queryClient.removeQueries({ queryKey: ["course-ext"] });
  }
}

export type PerformPhoneLoginInput = {
  phone: string;
  smsCode: string;
  queryClient?: QueryClient;
};

/**
 * 手机号 + 短信验证码登录教务。
 *
 * 与账密路径的差异：
 * - 平台只认手机号，登录后从档案里取学号（拿不到就提示改用手输学号）；
 * - 拿不到密码，因此**不写 SecureStore 的密码**（只存学号），冷启动不预填密码。
 *
 * 注意：发送短信验证码之前仍需要一次图形验证码（平台要求，见 handleSendSmsCode）。
 */
export async function performPhoneJiaowuLogin(
  input: PerformPhoneLoginInput,
): Promise<PerformJiaowuLoginResult> {
  const { phone, smsCode, queryClient } = input;
  const trimmedPhone = phone.trim();
  const trimmedCode = smsCode.trim();

  if (!trimmedPhone || !trimmedCode) {
    return { ok: false, message: "请输入手机号和短信验证码", nodeOk: false };
  }

  const loginResult = await bridgeJiaowuLoginByPhone({
    phone: trimmedPhone,
    smsCode: trimmedCode,
  });
  if (!loginResult.success) {
    return {
      ok: false,
      message: loginResult.message || "短信登录失败",
      nodeOk: false,
      needRefreshCaptcha: loginResult.needRefreshCaptcha,
    };
  }

  // 手机路径没有密码：学号由档案提供，且不落密码
  return finalizeJiaowuLogin({ studentId: "", password: "", savePassword: false, queryClient });
}

export type PerformWebVpnPortalInput = {
  studentId: string;
  password: string;
  captchaCode: string;
  captchaUuid: string;
  queryClient?: QueryClient;
};

/**
 * 校外：先登录 WebVPN 门户，再尝试直接进入教务。
 *
 * 学校侧是两套 CAS 应用（门户 appid 与教务 appid 不同），因此：
 * - 门户登录成功且教务会话已建立 → 直接收尾（一次验证码搞定）；
 * - 门户成功但教务仍要认证 → 返回 `needJiaowuCaptcha`，界面再要一张教务验证码，
 *   第二次调用 {@link performJiaowuLogin}（此时传输已是 webvpn 模式）。
 *
 * 仅在「校外访问」全局开关开启时才会被调用。
 */
export async function performWebVpnPortalLogin(
  input: PerformWebVpnPortalInput,
): Promise<PerformJiaowuLoginResult> {
  const { studentId, password, captchaCode, captchaUuid, queryClient } = input;
  const trimmedId = studentId.trim();
  const trimmedPwd = password.trim();

  if (!trimmedId || !trimmedPwd) {
    return { ok: false, message: "请输入学号和密码", nodeOk: false };
  }
  if (!captchaCode.trim()) {
    return { ok: false, message: "请输入图形验证码", nodeOk: false };
  }

  const portal = await bridgeLoginWebVpnPortal({
    studentId: trimmedId,
    password: trimmedPwd,
    captchaCode: captchaCode.trim(),
    captchaUuid,
  });
  if (!portal.success) {
    return {
      ok: false,
      message: portal.message,
      nodeOk: false,
      needRefreshCaptcha: portal.needRefreshCaptcha,
    };
  }

  if (portal.needJiaowuCaptcha) {
    return {
      ok: false,
      message: "WebVPN 已登录，请再输入一次教务验证码",
      nodeOk: false,
      needJiaowuCaptcha: true,
    };
  }

  return finalizeJiaowuLogin({
    studentId: trimmedId,
    password: trimmedPwd,
    savePassword: true,
    queryClient,
  });
}
