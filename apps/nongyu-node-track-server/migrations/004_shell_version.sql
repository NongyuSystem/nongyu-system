-- 壳版本分布聚合索引（大屏「壳版本分布」卡）。
-- 查询形如：stat_date 闭区间内按 user_id 分组取 MAX(received_at_ms)，
-- 再回表取该时刻的 app_version / platform；下列列顺序让分组与回表都能走索引。
CREATE INDEX IF NOT EXISTS idx_events_stat_user_seen
  ON events(stat_date, user_id, received_at_ms, app_version);