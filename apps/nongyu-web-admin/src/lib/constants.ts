export const ROUTES = {
  login: "/login",
  workspace: "/workspace",
  dashboard: "/dashboard",
  users: "/users",
  content: "/content",
  homeGreetings: "/home-greetings",
  agentChatSuggestions: "/agent-chat-suggestions",
  llmKeys: "/llm-keys",
  relatedSites: "/related-sites",
  ota: "/ota",
} as const;

/** 相关网站外链 */
export const RELATED_SITE_ALIYUN_URL = "https://www.aliyun.com";
export const RELATED_SITE_TENCENT_URL = "https://cloud.tencent.com";
/** 农屿品牌官网（非川农教务站） */
export const RELATED_SITE_NONGYU_URL = "http://101.43.34.229/";
/** 农屿 monorepo 源码仓库 */
export const RELATED_SITE_GITHUB_URL = "https://github.com/nongzhuan555/nongyu-system";

export const STORAGE_SESSION_KEY = "nongyu-admin:v1:session";
export const STORAGE_REMEMBER_STUDENT_NO_KEY = "nongyu-admin:v1:rememberedStudentNo";
export const STORAGE_DASHBOARD_PREFS_KEY = "nongyu.admin.dashboard.layout.v1";
export const STORAGE_AGENT_CONFIG_KEY = "nongyu-admin:v1:agent-config";
export const STORAGE_SHELL_LAYOUT_KEY = "nongyu-admin:v1:shell-layout";

/** 业务页前台静默刷新间隔 */
export const FOREGROUND_REFRESH_INTERVAL_MS = 60_000;

export const SIDEBAR_WIDTH_DEFAULT = 220;
export const SIDEBAR_WIDTH_MIN = 180;
export const SIDEBAR_WIDTH_MAX = 360;
export const SIDEBAR_WIDTH_COLLAPSED = 64;
export const ASSISTANT_WIDTH_DEFAULT = 420;
export const ASSISTANT_WIDTH_MIN = 320;
export const ASSISTANT_WIDTH_MAX = 720;

export function assistantSessionsKey(adminUserId: number): string {
  return `nongyu-admin:v1:assistant-sessions:${adminUserId}`;
}

export const ADMIN_LOGIN_PATH = "/api/admin/auth/login";
export const ADMIN_ME_PATH = "/api/admin/auth/me";
export const ADMIN_LOGOUT_PATH = "/api/admin/auth/logout";
export const ADMIN_PASSWORD_PATH = "/api/admin/auth/password";
export const ADMIN_HANDOFF_REDEEM_PATH = "/api/admin/auth/handoff-redeem";
export const ADMIN_USERS_PATH = "/api/admin/users";
export const ADMIN_POSTS_PATH = "/api/admin/posts";
export const ADMIN_DASHBOARD_OVERVIEW_PATH = "/api/admin/dashboard/overview";
export const ADMIN_DASHBOARD_GROWTH_PATH = "/api/admin/dashboard/user-growth";
export const ADMIN_DASHBOARD_DISTRIBUTION_PATH = "/api/admin/dashboard/user-distribution";
export const ADMIN_DASHBOARD_ACTIVE_DAYS_RANKING_PATH = "/api/admin/dashboard/active-days-ranking";
export const ADMIN_DASHBOARD_SHELL_VERSIONS_PATH = "/api/admin/dashboard/shell-versions";
export const ADMIN_TRACK_SAMPLE_RATE_PATH = "/api/admin/dashboard/track-sample-rate";
export const ADMIN_TRACK_OVERVIEW_PATH = "/api/admin/track/overview";
export const ADMIN_TRACK_DIMS_PATH = "/api/admin/track/dims";
export const ADMIN_TRACK_CRASHES_PATH = "/api/admin/track/crashes";
export const ADMIN_TRACK_LLM_PROXY_FAILS_PATH = "/api/admin/track/llm-proxy-fails";
export const ADMIN_TRACK_TREND_PATH = "/api/admin/track/trend";
export const ADMIN_TRACK_QUERY_PATH = "/api/admin/track/query";
export const ADMIN_LLM_KEYS_PATH = "/api/admin/llm/keys";
export const ADMIN_LLM_CHAT_PREFIX = "/api/admin/llm/v1";
export const ADMIN_HOME_GREETINGS_PATH = "/api/admin/home-greetings";
export const ADMIN_AGENT_CHAT_SUGGESTIONS_PATH = "/api/admin/agent-chat-suggestions";
/** 自建 OTA（hot-updater）管理端接口 */
export const ADMIN_OTA_CHANNELS_PATH = "/api/admin/ota/channels";
export const ADMIN_OTA_BUNDLES_PATH = "/api/admin/ota/bundles";
export const ADMIN_OTA_RELEASES_PATH = "/api/admin/ota/releases";
export const PLATFORM_LLM_MODEL = "glm-4.7-flash";

export const STUDENT_NO_PATTERN = /^\d{9}$/;
export const DEFAULT_USER_PAGE_SIZE = 20;
export const DEFAULT_POST_PAGE_SIZE = 20;
export const DEFAULT_LLM_KEY_PAGE_SIZE = 20;
export const DEFAULT_HOME_GREETING_PAGE_SIZE = 20;
export const DEFAULT_AGENT_CHAT_SUGGESTION_PAGE_SIZE = 20;
/** OTA bundle 列表一页条数（keyset 分页，cursor 由后端返回） */
export const DEFAULT_OTA_BUNDLE_LIMIT = 20;
/** 原生壳默认通道，与 apps/nongyu-rn-app 的 @hot-updater/expo 插件参数一致 */
export const OTA_DEFAULT_CHANNEL = "production";

export const AUTH_ERROR_CODES = {
  VALIDATION: 40001,
  /** 触发限流（与参数校验的 40001 分开，见 nongyu-node-server/src/lib/errors.ts） */
  RATE_LIMITED: 42901,
  UNAUTHORIZED: 40101,
  TOKEN_INVALID: 40102,
  TOKEN_EXPIRED: 40103,
  TOKEN_REVOKED: 40104,
  ACCOUNT_DISABLED: 40301,
  ADMIN_REQUIRED: 40302,
  ADMIN_PASSWORD_WRONG: 40303,
  USER_NOT_FOUND: 40401,
  LLM_KEY_NOT_FOUND: 40420,
  LLM_USER_DAILY_LIMIT: 42910,
  LLM_USER_BUSY: 42911,
  TRACK_BAD_GATEWAY: 50201,
  LLM_UPSTREAM_FAILED: 50210,
  TRACK_UNAVAILABLE: 50301,
  LLM_POOL_UNAVAILABLE: 50310,
  LLM_POOL_BUSY: 50311,
  INTERNAL: 50000,
} as const;
