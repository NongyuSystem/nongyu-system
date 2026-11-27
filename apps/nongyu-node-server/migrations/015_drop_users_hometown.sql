-- 隐私收敛：users 不再保存「家庭通讯地址」（来源为教务 homeAddress）。
--
-- 执行顺序（必须遵守，否则现网 500）：
--   1) 先发布不再读写 hometown 的 node-server 代码（USER_COLS / insert / update 已剔除）；
--   2) 再执行本迁移。
--   旧代码的 SELECT 列表含 hometown，列被删后会 ER_BAD_FIELD_ERROR，用户相关接口整体 500。
--
-- 幂等：列已不存在时为空操作，可安全重复执行（与 009_course_ext_schema_fix 同风格）。
-- 数据：DROP COLUMN 会连同历史地址一并物理删除，不可恢复（已由需求方确认）。

SET @has_hometown = (
  SELECT COUNT(*) > 0
  FROM information_schema.columns
  WHERE table_schema = DATABASE()
    AND table_name = 'users'
    AND column_name = 'hometown'
);

SET @drop_hometown_sql = IF(@has_hometown, 'ALTER TABLE users DROP COLUMN hometown', 'SELECT 1');

PREPARE stmt FROM @drop_hometown_sql;
EXECUTE stmt;
DEALLOCATE PREPARE stmt;