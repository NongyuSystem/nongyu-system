import { Table, Tag } from "antd";
import type { ColumnsType } from "antd/es/table";
import { displayText, formatAdminDateTime, formatCoverageRate } from "../../lib/format";
import type { ShellKind, ShellVersionItem, ShellVersions } from "../../types/dashboard";
import { SHELL_LABEL } from "./dashboardCharts";

/** 壳分组 Tag：沿用管理端既有 Tag 语义色（success / warning / default） */
function shellTag(shell: ShellKind) {
  if (shell === "modern") return <Tag color="success">{SHELL_LABEL.modern}</Tag>;
  if (shell === "legacy") return <Tag color="warning">{SHELL_LABEL.legacy}</Tag>;
  return <Tag>{SHELL_LABEL.unknown}</Tag>;
}

const columns: ColumnsType<ShellVersionItem> = [
  {
    title: "壳",
    dataIndex: "shell",
    width: 84,
    render: (shell: ShellKind) => shellTag(shell),
  },
  {
    title: "版本",
    dataIndex: "appVersion",
    width: 130,
    render: (_: string, row) => (
      <span className="text-[13px] text-ink">
        {displayText(row.appVersion)}
        {row.versionCode === null ? null : (
          <span className="ml-1 text-[12px] text-muted">({row.versionCode})</span>
        )}
      </span>
    ),
  },
  {
    title: "平台",
    dataIndex: "platform",
    width: 72,
    render: (value: string) => displayText(value),
  },
  {
    title: "用户数",
    dataIndex: "deviceCount",
    width: 84,
    align: "right",
    render: (value: number) => value,
  },
  {
    title: "占比",
    dataIndex: "share",
    width: 84,
    align: "right",
    render: (value: number) => formatCoverageRate(value),
  },
  {
    title: "最近活跃",
    dataIndex: "lastSeenAt",
    width: 132,
    render: (value: string | null) => formatAdminDateTime(value),
  },
];

/**
 * 壳版本明细：一行一个「版本 × 平台」，人数按用户去重（无 device_id，1 用户 ≈ 1 设备）。
 * 口径见 docs/nongyu-web-admin/specs/数据大屏-壳版本分布.md。
 */
export function ShellVersionsTable({
  data,
  loading,
}: {
  data: ShellVersions | null;
  loading: boolean;
}) {
  return (
    <Table<ShellVersionItem>
      size="small"
      rowKey={(row) => `${row.appVersion}|${row.platform}`}
      loading={loading}
      columns={columns}
      dataSource={data?.items ?? []}
      scroll={{ x: 620, y: 220 }}
      pagination={false}
      locale={{ emptyText: "暂无壳版本上报" }}
    />
  );
}
