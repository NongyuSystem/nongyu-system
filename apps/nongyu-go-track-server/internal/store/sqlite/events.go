package sqlite

import (
	"context"
	"database/sql"
	"fmt"
)

// EventRow 写入 events 表的一行（已校验）。
type EventRow struct {
	EventID      string
	UserID       int64
	StudentNo    string
	EventType    string
	EventName    string
	AppVersion   string
	Platform     string
	DeviceBrand  string
	SessionID    string
	DurationMs   *int64
	PropsJSON    string
	ClientTsMs   *int64
	ReceivedAtMs int64
	StatDate     string
}

// InsertEvent 幂等插入；duplicated=true 表示 UNIQUE(event_id) 命中。
func (s *Store) InsertEvent(ctx context.Context, tx *sql.Tx, row EventRow) (duplicated bool, err error) {
	var userID any
	if row.UserID > 0 {
		userID = row.UserID
	}
	res, err := tx.ExecContext(ctx, `
INSERT OR IGNORE INTO events (
  event_id, user_id, student_no, event_type, event_name, app_version, platform,
  device_brand, session_id, duration_ms, props_json, client_ts_ms, received_at_ms, stat_date
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
		row.EventID,
		userID,
		nullIfEmpty(row.StudentNo),
		row.EventType,
		row.EventName,
		nullIfEmpty(row.AppVersion),
		nullIfEmpty(row.Platform),
		nullIfEmpty(row.DeviceBrand),
		nullIfEmpty(row.SessionID),
		nullInt64(row.DurationMs),
		nullIfEmpty(row.PropsJSON),
		nullInt64(row.ClientTsMs),
		row.ReceivedAtMs,
		row.StatDate,
	)
	if err != nil {
		return false, fmt.Errorf("insert event: %w", err)
	}
	n, err := res.RowsAffected()
	if err != nil {
		return false, err
	}
	return n == 0, nil
}

// ShellVersionRow 壳版本分布的一行（版本 × 平台）。
type ShellVersionRow struct {
	AppVersion string
	Platform   string
	UserCount  int64
	LastSeenMs int64
}

// ShellVersions 按「用户窗口内最后一次上报的壳版本」分组统计活跃用户数。
//
// 口径：业务日闭区间 [from, to] 内 user_id 非空、app_version 非空的用户，
// 取其窗口内最大 received_at_ms 那条事件的 app_version / platform；
// 每个 user_id 只归属一次，因此组间互斥，求和 = 窗口内可识别版本的活跃用户数。
//
// 数据源用 events 而不是 user_presence：心跳采样丢弃时（writer.go:137-141 跳过落库后
// 仍以空 platform/appVersion 调 UpsertPresence）会把 presence 的版本写成 NULL，
// 直接按 presence 分组会漏掉大量用户；events 里历史版本始终完整。
//
// 全参数化绑定；建议索引见迁移说明（stat_date, user_id, received_at_ms, app_version）。
func (s *Store) ShellVersions(ctx context.Context, from, to string) ([]ShellVersionRow, error) {
	rows, err := s.read.QueryContext(ctx, `
WITH latest AS (
  SELECT user_id, MAX(received_at_ms) AS last_ms
  FROM events
  WHERE stat_date >= ? AND stat_date <= ?
    AND user_id IS NOT NULL
    AND app_version IS NOT NULL AND app_version <> ''
  GROUP BY user_id
),
picked AS (
  SELECT l.user_id AS user_id,
         MAX(e.app_version) AS app_version,
         MAX(COALESCE(e.platform, '')) AS platform,
         MAX(l.last_ms) AS last_ms
  FROM latest l
  JOIN events e
    ON e.user_id = l.user_id AND e.received_at_ms = l.last_ms
   AND e.stat_date >= ? AND e.stat_date <= ?
  GROUP BY l.user_id
)
SELECT app_version, platform, COUNT(*) AS user_count, MAX(last_ms) AS last_seen_ms
FROM picked
GROUP BY app_version, platform
ORDER BY user_count DESC, app_version DESC`, from, to, from, to)
	if err != nil {
		return nil, fmt.Errorf("shell versions: %w", err)
	}
	defer rows.Close()
	out := make([]ShellVersionRow, 0)
	for rows.Next() {
		var row ShellVersionRow
		if err := rows.Scan(&row.AppVersion, &row.Platform, &row.UserCount, &row.LastSeenMs); err != nil {
			return nil, err
		}
		out = append(out, row)
	}
	return out, rows.Err()
}

func (s *Store) WithWriteTx(ctx context.Context, fn func(*sql.Tx) error) error {
	tx, err := s.write.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback() }()
	if err := fn(tx); err != nil {
		return err
	}
	return tx.Commit()
}

func nullIfEmpty(s string) any {
	if s == "" {
		return nil
	}
	return s
}

func nullInt64(v *int64) any {
	if v == nil {
		return nil
	}
	return *v
}
