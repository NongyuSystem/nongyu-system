import { tool } from "nongyu-agent-sdk";
import { z } from "zod";
import { fetchAdminUser, listAdminUsers } from "../../lib/adminApi";

export const adminUsersListTool = tool({
  name: "admin_users_list",
  description:
    "按关键词/角色/状态/学院/年级/是否在线/是否今日活跃分页查询农屿用户列表，可按累计活跃天数或注册时间排序。查人、搜学号、筛管理员、查当前在线或今日活跃用户时必须调用。只读。",
  inputSchema: z.object({
    keyword: z.string().optional().describe("学号或姓名模糊"),
    role: z
      .union([z.literal(0), z.literal(1)])
      .optional()
      .describe("0 普通 1 管理员"),
    status: z
      .union([z.literal(0), z.literal(1)])
      .optional()
      .describe("0 禁用 1 正常"),
    college: z.string().optional().describe("学院全称精确筛选"),
    grade: z.string().optional().describe("年级精确筛选"),
    isOnline: z.literal(1).optional().describe("传 1 仅查当前在线（与大屏口径一致）"),
    activeToday: z
      .literal(1)
      .optional()
      .describe("传 1 仅查今日活跃（last_active_at 业务日，近似活跃，非 DAU）"),
    sortBy: z
      .enum(["activeDays", "createdAt"])
      .optional()
      .describe("排序字段：activeDays 累计活跃天数 / createdAt 注册时间"),
    sortOrder: z.enum(["asc", "desc"]).optional().describe("配合 sortBy 使用"),
    page: z.number().int().min(1).optional(),
    pageSize: z.number().int().min(1).max(50).optional(),
  }),
  render: { component: "AdminUserList" },
  execute: async (input) => {
    return listAdminUsers({
      keyword: input.keyword,
      role: input.role,
      status: input.status,
      college: input.college,
      grade: input.grade,
      isOnline: input.isOnline,
      activeToday: input.activeToday,
      sortBy: input.sortBy,
      sortOrder: input.sortBy ? (input.sortOrder ?? "desc") : undefined,
      page: input.page ?? 1,
      pageSize: input.pageSize ?? 20,
    });
  },
});

export const adminUserDetailTool = tool({
  name: "admin_user_detail",
  description:
    "按用户 id 查询用户详情（档案、在线、设备）。只读，不能改角色或密码。不返回可用的用户偏好设置（App 设置未同步远程）。",
  inputSchema: z.object({
    id: z.number().int().positive(),
  }),
  render: { component: "AdminUserDetail" },
  execute: async (input) => fetchAdminUser(input.id),
});
