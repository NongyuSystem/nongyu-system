/**
 * 教务数据资源清单。
 *
 * 查询键（`['jiaowu', resource, studentId?]`）与本地持久化缓存键共用同一套命名，
 * 单独成文件是为了让 cache store 与 hook 各取所需，避免互相 import 形成环。
 *
 * @module modules/jiaowu/constants/resources
 */

/** 教务资源：七大子页 + 课表 */
export const JIAOWU_RESOURCES = [
  "notice",
  "competition",
  "progress",
  "score",
  "rank",
  "exam",
  "plan",
  "course",
] as const;

/** 教务资源枚举 */
export type JiaowuResource = (typeof JIAOWU_RESOURCES)[number];
