-- 农屿密码（v5 项一 1-c）
-- 与 admin_password_hash 语义分开：前者服务 App 登录，后者只服务管理端，避免重置入口混用越权（v5 R1-4）。
ALTER TABLE users
  ADD COLUMN user_password_hash VARCHAR(255) NULL COMMENT '农屿密码 bcrypt 哈希；NULL=未设置' AFTER admin_password_hash,
  ADD COLUMN user_password_set_at DATETIME(3) NULL COMMENT '农屿密码设置/变更时间' AFTER user_password_hash;