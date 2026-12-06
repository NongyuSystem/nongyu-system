import type { ResultSetHeader, RowDataPacket } from "mysql2/promise";
import { getEnv } from "../../config/env.js";
import { getPool, type PoolConnection } from "../../lib/db.js";
import { businessDayUtcRange } from "../../lib/time.js";

export type UserRow = {
  id: number;
  student_no: string;
  name: string;
  major: string | null;
  college: string | null;
  class_name: string | null;
  grade: string | null;
  gender: 0 | 1 | 2;
  campus: string | null;
  qq: string | null;
  role: 0 | 1 | 2;
  admin_password_hash: string | null;
  /** 农屿密码哈希（NULL = 未设置，不可用农屿密码登录） */
  user_password_hash: string | null;
  /** 农屿密码设置/变更时间 */
  user_password_set_at: Date | null;
  status: 0 | 1;
  is_online: number;
  last_active_at: Date | null;
  /** 累计活跃天数（上线后向前累计） */
  active_days: number;
  /** 最近一次已计入的业务日 */
  active_day_bucket: Date | string | null;
  last_login_at: Date | null;
  device_brand: string | null;
  device_model: string | null;
  device_os: string | null;
  current_device_id: string | null;
  token_version: number;
  created_at: Date;
  updated_at: Date;
};

const USER_COLS = `id, student_no, name, major, college, class_name, grade, gender, campus, qq,
  role, admin_password_hash, user_password_hash, user_password_set_at, status, is_online, last_active_at, active_days, active_day_bucket, last_login_at,
  device_brand, device_model, device_os, current_device_id, token_version, created_at, updated_at`;

/** 业务日变更时 active_days+1，并写入当日 bucket（SQL 片段，参数传两次 dateKey） */
const BUMP_ACTIVE_DAYS_SQL = `active_days = IF(active_day_bucket IS NULL OR active_day_bucket <> ?, active_days + 1, active_days),
      active_day_bucket = IF(active_day_bucket IS NULL OR active_day_bucket <> ?, ?, active_day_bucket)`;

export async function findUserById(id: number, conn?: PoolConnection): Promise<UserRow | null> {
  const db = conn ?? getPool();
  const [rows] = await db.query<(UserRow & RowDataPacket)[]>(
    `SELECT ${USER_COLS} FROM users WHERE id = ? LIMIT 1`,
    [id],
  );
  return rows[0] ?? null;
}

export async function findUserByStudentNo(
  studentNo: string,
  conn?: PoolConnection,
): Promise<UserRow | null> {
  const db = conn ?? getPool();
  const [rows] = await db.query<(UserRow & RowDataPacket)[]>(
    `SELECT ${USER_COLS} FROM users WHERE student_no = ? LIMIT 1`,
    [studentNo],
  );
  return rows[0] ?? null;
}

export type InsertUserInput = {
  studentNo: string;
  name: string;
  major: string | null;
  college: string | null;
  className: string | null;
  grade: string | null;
  gender: 0 | 1 | 2;
  campus: string | null;
  qq: string | null;
  deviceId: string;
  deviceBrand: string | null;
  deviceModel: string | null;
  deviceOs: string | null;
};

export async function insertUser(input: InsertUserInput, conn: PoolConnection): Promise<number> {
  const { dateKey } = businessDayUtcRange(getEnv().BUSINESS_TZ);
  const [result] = await conn.query<ResultSetHeader>(
    `INSERT INTO users (
      student_no, name, major, college, class_name, grade, gender, campus, qq,
      is_online, last_active_at, active_days, active_day_bucket, last_login_at,
      device_brand, device_model, device_os, current_device_id, token_version
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, UTC_TIMESTAMP(3), 1, ?, UTC_TIMESTAMP(3), ?, ?, ?, ?, 1)`,
    [
      input.studentNo,
      input.name,
      input.major,
      input.college,
      input.className,
      input.grade,
      input.gender,
      input.campus,
      input.qq,
      dateKey,
      input.deviceBrand,
      input.deviceModel,
      input.deviceOs,
      input.deviceId,
    ],
  );
  return result.insertId;
}

export async function updateUserOnAppLogin(
  id: number,
  input: {
    name: string;
    major: string | null;
    college: string | null;
    className: string | null;
    grade: string | null;
    gender: 0 | 1 | 2;
    campus: string | null;
    keepQq: string | null;
    deviceId: string;
    deviceBrand: string | null;
    deviceModel: string | null;
    deviceOs: string | null;
    /** 换设备时为 true；同设备再登录为 false */
    bumpTokenVersion: boolean;
  },
  conn: PoolConnection,
): Promise<void> {
  const versionSql = input.bumpTokenVersion
    ? "token_version = token_version + 1"
    : "token_version = token_version";
  const { dateKey } = businessDayUtcRange(getEnv().BUSINESS_TZ);
  await conn.query(
    `UPDATE users SET
      name = ?, major = ?, college = ?, class_name = ?, grade = ?, gender = ?,
      campus = ?,
      qq = ?,
      is_online = 1,
      last_active_at = UTC_TIMESTAMP(3),
      last_login_at = UTC_TIMESTAMP(3),
      ${BUMP_ACTIVE_DAYS_SQL},
      device_brand = ?, device_model = ?, device_os = ?,
      current_device_id = ?,
      ${versionSql}
    WHERE id = ?`,
    [
      input.name,
      input.major,
      input.college,
      input.className,
      input.grade,
      input.gender,
      input.campus,
      input.keepQq,
      dateKey,
      dateKey,
      dateKey,
      input.deviceBrand,
      input.deviceModel,
      input.deviceOs,
      input.deviceId,
      id,
    ],
  );
}

export async function setUserRole(
  id: number,
  role: 0 | 1 | 2,
  conn?: PoolConnection,
): Promise<void> {
  const db = conn ?? getPool();
  await db.query(`UPDATE users SET role = ? WHERE id = ?`, [role, id]);
}

export async function logoutAppUser(id: number): Promise<void> {
  await getPool().query(
    `UPDATE users SET is_online = 0, token_version = token_version + 1 WHERE id = ?`,
    [id],
  );
}

export async function updateUserQq(id: number, qq: string | null): Promise<void> {
  await getPool().query(`UPDATE users SET qq = ? WHERE id = ?`, [qq, id]);
}

export async function updateUserPresence(
  id: number,
  isOnline: 0 | 1,
  lastActiveAt: Date,
): Promise<boolean> {
  const user = await findUserById(id);
  if (!user) return false;
  // 业务日按 last_active_at 所在日历日（与今日活跃筛选同源时区）
  const { dateKey } = businessDayUtcRange(getEnv().BUSINESS_TZ, lastActiveAt);
  await getPool().query(
    `UPDATE users SET
      is_online = ?,
      last_active_at = ?,
      ${BUMP_ACTIVE_DAYS_SQL}
     WHERE id = ?`,
    [isOnline, lastActiveAt, dateKey, dateKey, dateKey, id],
  );
  return true;
}

/** 与 Track `PRESENCE_OFFLINE_AFTER_MS` 默认 10 分钟对齐 */
export const ONLINE_FRESH_WINDOW_SEC = 600;

/**
 * 将「标在线但已超过心跳窗口」的用户清为离线。
 * Track→Node 回写失败时，仅靠 is_online 位会永久卡住。
 */
export async function clearStaleOnlineUsers(
  freshWindowSec: number = ONLINE_FRESH_WINDOW_SEC,
): Promise<number> {
  const [result] = await getPool().query<ResultSetHeader>(
    `UPDATE users
     SET is_online = 0
     WHERE is_online = 1
       AND (
         last_active_at IS NULL
         OR last_active_at < (UTC_TIMESTAMP(3) - INTERVAL ? SECOND)
       )`,
    [freshWindowSec],
  );
  return Number(result.affectedRows ?? 0);
}

function buildListOrderSql(
  sortBy?: "activeDays" | "createdAt",
  sortOrder?: "asc" | "desc",
): string {
  if (!sortBy) return "id DESC";
  const dir = sortOrder === "asc" ? "ASC" : "DESC";
  if (sortBy === "activeDays") return `active_days ${dir}, id ASC`;
  // createdAt
  return `created_at ${dir}, id ASC`;
}

/** 返回当前用户表中出现的去重学院和年级列表（排除 NULL 与空字符串） */
export async function listUserFilterOptions(): Promise<{
  colleges: string[];
  grades: string[];
}> {
  const pool = getPool();
  const [collegeRows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT college FROM users WHERE college IS NOT NULL AND college <> '' ORDER BY college`,
  );
  const [gradeRows] = await pool.query<RowDataPacket[]>(
    `SELECT DISTINCT grade FROM users WHERE grade IS NOT NULL AND grade <> '' ORDER BY grade`,
  );
  return {
    colleges: collegeRows.map((r) => r.college as string),
    grades: gradeRows.map((r) => r.grade as string),
  };
}

export async function listUsersAdmin(params: {
  offset: number;
  pageSize: number;
  keyword?: string;
  role?: number;
  status?: number;
  college?: string;
  grade?: string;
  /** 仅 `1`：当前在线（须与大屏口径一致，调用方先 clearStale） */
  isOnline?: 1;
  /** 仅 `1`：今日活跃（last_active_at 落在 BUSINESS_TZ 业务日） */
  activeToday?: 1;
  activeDayStart?: Date;
  activeDayEnd?: Date;
  /** 省略则 id DESC；支持 activeDays / createdAt */
  sortBy?: "activeDays" | "createdAt";
  sortOrder?: "asc" | "desc";
}): Promise<{ rows: UserRow[]; total: number }> {
  const where: string[] = ["1=1"];
  const args: unknown[] = [];
  if (params.keyword) {
    where.push("(student_no LIKE ? OR name LIKE ?)");
    args.push(`%${params.keyword}%`, `%${params.keyword}%`);
  }
  if (params.role !== undefined) {
    where.push("role = ?");
    args.push(params.role);
  }
  if (params.status !== undefined) {
    where.push("status = ?");
    args.push(params.status);
  }
  if (params.college !== undefined) {
    where.push("college = ?");
    args.push(params.college);
  }
  if (params.grade !== undefined) {
    where.push("grade = ?");
    args.push(params.grade);
  }
  if (params.isOnline === 1) {
    where.push(
      "is_online = 1 AND last_active_at IS NOT NULL AND last_active_at >= (UTC_TIMESTAMP(3) - INTERVAL ? SECOND)",
    );
    args.push(ONLINE_FRESH_WINDOW_SEC);
  }
  if (params.activeToday === 1) {
    if (!params.activeDayStart || !params.activeDayEnd) {
      throw new Error("activeToday 筛选缺少业务日边界");
    }
    where.push("last_active_at >= ? AND last_active_at < ?");
    args.push(params.activeDayStart, params.activeDayEnd);
  }
  const whereSql = where.join(" AND ");
  const orderSql = buildListOrderSql(params.sortBy, params.sortOrder);
  const pool = getPool();
  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS c FROM users WHERE ${whereSql}`,
    args,
  );
  const [rows] = await pool.query<(UserRow & RowDataPacket)[]>(
    `SELECT ${USER_COLS} FROM users WHERE ${whereSql} ORDER BY ${orderSql} LIMIT ? OFFSET ?`,
    [...args, params.pageSize, params.offset],
  );
  return { rows, total: Number(countRows[0]?.c ?? 0) };
}

export type ActiveDaysRankingRow = {
  id: number;
  student_no: string;
  name: string;
  active_days: number;
};

/** 正常账号且累计天数>0 的活跃排行 */
export async function listActiveDaysRanking(params: {
  limit: 50 | 100 | 200;
  order: "asc" | "desc";
}): Promise<ActiveDaysRankingRow[]> {
  const orderSql = params.order === "asc" ? "ASC" : "DESC";
  const [rows] = await getPool().query<(ActiveDaysRankingRow & RowDataPacket)[]>(
    `SELECT id, student_no, name, active_days
     FROM users
     WHERE status = 1 AND active_days > 0
     ORDER BY active_days ${orderSql}, id ASC
     LIMIT ?`,
    [params.limit],
  );
  return rows.map((r) => ({
    id: Number(r.id),
    student_no: r.student_no,
    name: r.name,
    active_days: Number(r.active_days),
  }));
}

export async function patchUserAdmin(
  id: number,
  patch: { role?: 0 | 1; status?: 0 | 1 },
): Promise<void> {
  const sets: string[] = [];
  const args: unknown[] = [];
  if (patch.role !== undefined) {
    sets.push("role = ?");
    args.push(patch.role);
    if (patch.role === 0) {
      sets.push("admin_password_hash = NULL");
    }
  }
  if (patch.status !== undefined) {
    sets.push("status = ?");
    args.push(patch.status);
  }
  if (!sets.length) return;
  args.push(id);
  await getPool().query(`UPDATE users SET ${sets.join(", ")} WHERE id = ?`, args);
}

export async function setAdminPasswordHash(id: number, hash: string): Promise<void> {
  await getPool().query(`UPDATE users SET admin_password_hash = ? WHERE id = ?`, [hash, id]);
}

/**
 * 写入农屿密码哈希，并让**其它设备**的旧会话失效。
 *
 * 保留当前设备：调用方随后用返回的新 token_version 重新签一次 token 给本机。
 * 这样"密码被改了但旧设备还留着长会话"的窗口就被关掉了。
 *
 * @returns 新的 token_version
 */
export async function setUserPasswordHash(id: number, hash: string): Promise<number> {
  const pool = getPool();
  await pool.query(
    `UPDATE users SET user_password_hash = ?, user_password_set_at = CURRENT_TIMESTAMP(3),
       token_version = token_version + 1, updated_at = CURRENT_TIMESTAMP(3)
     WHERE id = ?`,
    [hash, id],
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT token_version FROM users WHERE id = ? LIMIT 1`,
    [id],
  );
  return Number(rows[0]?.token_version ?? 0);
}

export async function countUsers(): Promise<number> {
  const [rows] = await getPool().query<RowDataPacket[]>(`SELECT COUNT(*) AS c FROM users`);
  return Number(rows[0]?.c ?? 0);
}
