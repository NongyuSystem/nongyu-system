import {
  Alert,
  Button,
  InputNumber,
  Modal,
  Select,
  Slider,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  message,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import { useEffect, useEffectEvent, useState } from "react";
import { PageFrame } from "../components/layout/PageFrame";
import { useForegroundRefresh } from "../hooks/useForegroundRefresh";
import { AdminApiError } from "../lib/adminApi";
import {
  AUTH_ERROR_CODES,
  DEFAULT_OTA_BUNDLE_LIMIT,
  FOREGROUND_REFRESH_INTERVAL_MS,
  OTA_DEFAULT_CHANNEL,
} from "../lib/constants";
import { displayText, formatAdminDateTime, formatFileSize } from "../lib/format";
import {
  deleteOtaBundle,
  listOtaBundles,
  listOtaChannels,
  promoteOtaBundle,
  setBundleRollout,
} from "../lib/otaApi";
import { useModalWidth } from "../lib/responsive";
import type { OtaBundleRow, OtaChannel, OtaPlatform } from "../types/ota";

type PlatformFilter = "all" | OtaPlatform;

/** 发布（copy，源渠道保留）/ 回滚（move，指针移动） */
type PromoteMode = "promote" | "rollback";

type PromoteDraft = {
  mode: PromoteMode;
  row: OtaBundleRow;
};

/** 灰度取值步长（Slider 与数字输入框共用） */
const ROLLOUT_STEP = 5;

/**
 * 灰度百分比 → 状态 Tag。100 全量、1–99 灰度 N%（warning 色、需要关注）、
 * 0 已暂停（default 色）。口径与后端 rollout_cohort_count 千分制换算后的整数一致。
 */
function describeRollout(rollout: number): { text: string; color?: string } {
  if (rollout >= 100) return { text: "全量" };
  if (rollout <= 0) return { text: "已暂停" };
  return { text: `灰度 ${rollout}%`, color: "warning" };
}

const PLATFORM_OPTIONS: { value: PlatformFilter; label: string }[] = [
  { value: "all", label: "全部平台" },
  { value: "android", label: "Android" },
  { value: "ios", label: "iOS" },
];

const MODE_TEXT: Record<PromoteMode, { title: string; hint: string; verb: string }> = {
  promote: {
    title: "发布到渠道",
    hint: "copy 方式：把该 Bundle 写入目标渠道的发布指针，源渠道保持不变。",
    verb: "发布",
  },
  rollback: {
    title: "回滚到渠道",
    hint: "move 方式：把该 Bundle 的发布指针移动到目标渠道，源渠道不再指向它。",
    verb: "回滚",
  },
};

function shortBundleId(id: string): string {
  return id.length <= 14 ? id : `${id.slice(0, 8)}…${id.slice(-4)}`;
}

function shortHash(hash: string | null): string {
  if (hash === null) return "—";
  return hash.length <= 12 ? hash : `${hash.slice(0, 10)}…`;
}

function toErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof AdminApiError) {
    if (err.code === AUTH_ERROR_CODES.ADMIN_REQUIRED) {
      return "当前会话无权管理热更新，请先在农屿 App 使用该学号登录完成建档。";
    }
    return err.serverMessage;
  }
  return fallback;
}

/**
 * 热更新（自建 OTA）：查询 hot-updater Bundle，向指定渠道发布 / 回滚 / 调整灰度 / 删除。
 * 列表为 keyset（cursor）分页，页面自己维护 cursor 栈以支持上一页。
 */
export function OtaPage() {
  const modalWidth = useModalWidth(480);
  const [platform, setPlatform] = useState<PlatformFilter>("all");
  /** cursor 栈：cursors[0] 恒为第一页（null），长度即「当前第 N 页」 */
  const [cursors, setCursors] = useState<(string | null)[]>([null]);
  const [items, setItems] = useState<OtaBundleRow[]>([]);
  const [total, setTotal] = useState(0);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [channels, setChannels] = useState<OtaChannel[]>([]);
  const [channelsLoading, setChannelsLoading] = useState(true);
  const [channelsError, setChannelsError] = useState<string | null>(null);

  const [draft, setDraft] = useState<PromoteDraft | null>(null);
  const [targetChannel, setTargetChannel] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  /** 灰度弹窗：打开时把行上的 rollout / enabled 抄进本地草稿，保存时整体提交 */
  const [rolloutDraft, setRolloutDraft] = useState<OtaBundleRow | null>(null);
  const [rolloutValue, setRolloutValue] = useState(100);
  const [rolloutEnabled, setRolloutEnabled] = useState(true);

  const pageIndex = cursors.length - 1;
  const currentCursor = cursors[pageIndex] ?? null;

  const loadBundles = useEffectEvent(async (silent = false) => {
    const cursor = currentCursor ?? undefined;
    if (!silent) {
      setLoading(true);
      setError(null);
    }
    try {
      const page = await listOtaBundles({
        platform: platform === "all" ? undefined : platform,
        limit: DEFAULT_OTA_BUNDLE_LIMIT,
        cursor,
      });
      setItems(page.items);
      setTotal(page.total);
      setNextCursor(page.nextCursor);
      if (silent) setError(null);
    } catch (err) {
      if (silent) return;
      setItems([]);
      setTotal(0);
      setNextCursor(null);
      setError(toErrorMessage(err, "网络异常，请稍后重试"));
    } finally {
      if (!silent) setLoading(false);
    }
  });

  const loadChannels = useEffectEvent(async () => {
    setChannelsLoading(true);
    setChannelsError(null);
    try {
      setChannels(await listOtaChannels());
    } catch (err) {
      setChannels([]);
      setChannelsError(toErrorMessage(err, "渠道列表加载失败"));
    } finally {
      setChannelsLoading(false);
    }
  });

  useEffect(() => {
    void loadBundles();
  }, [platform, cursors]);

  useEffect(() => {
    void loadChannels();
  }, []);

  useForegroundRefresh(() => void loadBundles(true), {
    intervalMs: FOREGROUND_REFRESH_INTERVAL_MS,
    enabled: draft === null && rolloutDraft === null,
  });

  function handleRefresh() {
    void loadChannels();
    void loadBundles();
  }

  function handlePlatformChange(next: PlatformFilter) {
    setPlatform(next);
    setCursors([null]);
  }

  function goNext() {
    if (nextCursor === null) return;
    setCursors((prev) => [...prev, nextCursor]);
  }

  function goPrev() {
    setCursors((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }

  function openPromote(row: OtaBundleRow, mode: PromoteMode) {
    if (channels.length === 0) {
      message.warning("暂无可用渠道，请先刷新渠道列表");
      return;
    }
    const fallback = channels.find((channel) => channel.name !== row.channel) ?? channels[0];
    setTargetChannel(fallback?.name ?? "");
    setDraft({ mode, row });
  }

  async function handlePromote() {
    if (draft === null) return;
    const channel = targetChannel.trim();
    if (channel === "") {
      message.error("请选择目标渠道");
      return;
    }
    setSubmitting(true);
    try {
      await promoteOtaBundle(draft.row.id, {
        channel,
        action: draft.mode === "promote" ? "copy" : "move",
      });
      message.success(`已${MODE_TEXT[draft.mode].verb}到渠道 ${channel}`);
      setDraft(null);
      void loadBundles();
    } catch (err) {
      message.error(toErrorMessage(err, `${MODE_TEXT[draft.mode].verb}失败`));
    } finally {
      setSubmitting(false);
    }
  }

  /**
   * 打开灰度弹窗。灰度策略挂在 release 上（releaseId），没有发布记录的 bundle
   * 无法调整，这里先拦一道，避免用户点了才收到后端 404。
   */
  function openRollout(row: OtaBundleRow) {
    if (row.releaseId === undefined) {
      message.warning("该 bundle 没有发布记录，无法调整灰度");
      return;
    }
    // 缺省按「全量 + 启用」开局（旧后端不下发 rollout 时也不会误显示 0%）
    setRolloutValue(row.rollout ?? 100);
    setRolloutEnabled(row.enabled ?? true);
    setRolloutDraft(row);
  }

  async function handleSaveRollout() {
    if (rolloutDraft === null) return;
    setSubmitting(true);
    try {
      const result = await setBundleRollout(rolloutDraft.id, {
        rollout: rolloutValue,
        enabled: rolloutEnabled,
      });
      message.success(
        result === null
          ? "灰度已更新"
          : `已保存：灰度 ${result.rollout}%，${result.enabled ? "启用" : "暂停"}`,
      );
      setRolloutDraft(null);
      void loadBundles();
    } catch (err) {
      message.error(toErrorMessage(err, "调整灰度失败"));
    } finally {
      setSubmitting(false);
    }
  }

  function confirmDelete(row: OtaBundleRow) {
    Modal.confirm({
      title: "删除 Bundle",
      content: `确认删除 Bundle「${shortBundleId(row.id)}」？删除后该包不可再发布，此操作不可恢复。`,
      okText: "删除",
      okButtonProps: { danger: true },
      cancelText: "取消",
      onOk: async () => {
        try {
          await deleteOtaBundle(row.id);
          message.success("已删除");
          // 删掉本页最后一条时退回上一页，避免停在空页
          if (items.length === 1 && pageIndex > 0) {
            setCursors((prev) => prev.slice(0, -1));
          } else {
            void loadBundles();
          }
        } catch (err) {
          message.error(toErrorMessage(err, "删除失败"));
          throw err;
        }
      },
    });
  }

  const columns: ColumnsType<OtaBundleRow> = [
    {
      title: "Bundle ID",
      dataIndex: "id",
      width: 170,
      fixed: "left",
      render: (id: string, row) => (
        <Tooltip title={row.id}>
          <span className="font-mono text-[13px] text-ink">{shortBundleId(id)}</span>
        </Tooltip>
      ),
    },
    {
      title: "平台",
      dataIndex: "platform",
      width: 90,
      render: (value: OtaBundleRow["platform"]) => (
        <Tag>{value === "unknown" ? "未知" : value}</Tag>
      ),
    },
    {
      title: "渠道",
      dataIndex: "channel",
      width: 120,
      render: (value: string | null) =>
        value === null ? (
          "—"
        ) : (
          <Tag color={value === OTA_DEFAULT_CHANNEL ? "success" : undefined}>{value}</Tag>
        ),
    },
    {
      title: "appVersion / 指纹",
      width: 190,
      render: (_: unknown, row) => (
        <div className="flex flex-col leading-5">
          <span className="text-ink">{displayText(row.appVersion ?? row.targetAppVersion)}</span>
          <span className="font-mono text-[12px] text-muted">{shortHash(row.fingerprintHash)}</span>
        </div>
      ),
    },
    {
      title: "大小",
      dataIndex: "fileSize",
      width: 100,
      render: (value: number | null) => (
        <span className="tabular-nums">{formatFileSize(value)}</span>
      ),
    },
    {
      title: "创建时间",
      dataIndex: "createdAt",
      width: 170,
      responsive: ["md"],
      render: (value: string | null) => (
        <span className="tabular-nums">{formatAdminDateTime(value)}</span>
      ),
    },
    {
      title: "状态",
      width: 170,
      render: (_: unknown, row) => {
        // 灰度 Tag：100% 全量 / 1–99% 灰度 N%（warning）/ 0% 已暂停
        const rolloutTag = row.rollout === undefined ? null : describeRollout(row.rollout);
        return (
          <Space size={4} wrap>
            {row.enabled === null ? (
              <Tag>未知</Tag>
            ) : row.enabled ? (
              <Tag color="success">启用</Tag>
            ) : (
              <Tag>停用</Tag>
            )}
            {rolloutTag === null ? null : <Tag color={rolloutTag.color}>{rolloutTag.text}</Tag>}
            {row.shouldForceUpdate ? <Tag color="warning">强制</Tag> : null}
            {row.message === null ? null : (
              <Tooltip title={row.message}>
                <Tag>说明</Tag>
              </Tooltip>
            )}
          </Space>
        );
      },
    },
    {
      title: "操作",
      width: 240,
      fixed: "right",
      render: (_: unknown, row) => (
        <Space size="small">
          <Button type="link" size="small" onClick={() => openPromote(row, "promote")}>
            发布
          </Button>
          <Button type="link" size="small" onClick={() => openPromote(row, "rollback")}>
            回滚
          </Button>
          {row.releaseId === undefined ? (
            <Tooltip title="该 bundle 没有发布记录，无法调整灰度">
              <span>
                <Button type="link" size="small" disabled>
                  灰度
                </Button>
              </span>
            </Tooltip>
          ) : (
            <Button type="link" size="small" onClick={() => openRollout(row)}>
              灰度
            </Button>
          )}
          <Button type="link" size="small" danger onClick={() => confirmDelete(row)}>
            删除
          </Button>
        </Space>
      ),
    },
  ];

  const channelOptions = channels.map((channel) => ({
    value: channel.name,
    label: channel.name,
  }));

  return (
    <PageFrame
      title="热更新"
      description="管理自建 OTA（hot-updater）Bundle：查看各渠道已发布版本，向渠道发布或回滚，按 cohort 调整灰度，并清理不再使用的包。"
      toolbar={
        <>
          <Select<PlatformFilter>
            value={platform}
            className="w-full sm:w-[140px]"
            options={PLATFORM_OPTIONS}
            onChange={handlePlatformChange}
          />
          <Button onClick={handleRefresh}>刷新</Button>
          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
            <span className="text-[13px] text-muted">渠道</span>
            {channelsLoading ? (
              <span className="text-[13px] text-muted">加载中…</span>
            ) : channelsError !== null ? (
              <>
                <span className="text-[13px] text-[#C62828]">{channelsError}</span>
                <Button size="small" type="link" onClick={() => void loadChannels()}>
                  重试
                </Button>
              </>
            ) : channels.length === 0 ? (
              <span className="text-[13px] text-muted">暂无渠道</span>
            ) : (
              channels.map((channel) => (
                <Tooltip key={channel.id} title={`渠道 ID：${channel.id}`}>
                  <Tag color={channel.name === OTA_DEFAULT_CHANNEL ? "success" : undefined}>
                    {channel.name}
                  </Tag>
                </Tooltip>
              ))
            )}
          </div>
        </>
      }
    >
      {error !== null ? (
        <Alert
          className="mb-4"
          type="error"
          showIcon
          message={error}
          action={
            <Button size="small" onClick={() => void loadBundles()}>
              重试
            </Button>
          }
        />
      ) : null}

      <Table
        rowKey="id"
        loading={loading}
        size="middle"
        columns={columns}
        dataSource={items}
        pagination={false}
        scroll={{ x: 1180 }}
        locale={{ emptyText: "暂无 Bundle 记录" }}
      />

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[13px] text-muted">
          第 {pageIndex + 1} 页 · 共 {total} 条
        </p>
        <Space size="small">
          <Button disabled={pageIndex === 0 || loading} onClick={goPrev}>
            上一页
          </Button>
          <Button disabled={nextCursor === null || loading} onClick={goNext}>
            下一页
          </Button>
        </Space>
      </div>

      <Modal
        title={draft === null ? "" : MODE_TEXT[draft.mode].title}
        open={draft !== null}
        centered
        width={modalWidth}
        okText={draft === null ? "确定" : MODE_TEXT[draft.mode].verb}
        cancelText="取消"
        confirmLoading={submitting}
        onOk={() => void handlePromote()}
        onCancel={() => setDraft(null)}
      >
        {draft === null ? null : (
          <div className="flex flex-col gap-3 pt-2">
            <div className="rounded-xl border border-line-soft bg-elev px-3 py-2 text-[13px] leading-5 text-muted">
              <p className="break-all font-mono text-ink">{draft.row.id}</p>
              <p>
                平台 {draft.row.platform === "unknown" ? "未知" : draft.row.platform} · 当前渠道{" "}
                {displayText(draft.row.channel)} · 版本{" "}
                {displayText(draft.row.appVersion ?? draft.row.targetAppVersion)}
              </p>
            </div>
            <label className="flex flex-col gap-1 text-[13px] text-muted">
              目标渠道
              <Select
                value={targetChannel === "" ? undefined : targetChannel}
                placeholder="选择目标渠道"
                options={channelOptions}
                onChange={(value: string) => setTargetChannel(value)}
                className="w-full"
              />
            </label>
            <p className="text-[13px] leading-5 text-muted">{MODE_TEXT[draft.mode].hint}</p>
          </div>
        )}
      </Modal>

      <Modal
        title="调整灰度"
        open={rolloutDraft !== null}
        centered
        width={modalWidth}
        okText="保存"
        cancelText="取消"
        confirmLoading={submitting}
        onOk={() => void handleSaveRollout()}
        onCancel={() => setRolloutDraft(null)}
      >
        {rolloutDraft === null ? null : (
          <div className="flex flex-col gap-4 pt-2">
            <div className="rounded-xl border border-line-soft bg-elev px-3 py-2 text-[13px] leading-5 text-muted">
              <p className="break-all font-mono text-ink">{rolloutDraft.id}</p>
              <p>
                渠道 {displayText(rolloutDraft.channel)} · 平台{" "}
                {rolloutDraft.platform === "unknown" ? "未知" : rolloutDraft.platform} · 版本{" "}
                {displayText(rolloutDraft.appVersion ?? rolloutDraft.targetAppVersion)}
              </p>
              <p className="break-all font-mono text-[12px]">
                release {displayText(rolloutDraft.releaseId)} · revision{" "}
                {rolloutDraft.revision ?? "—"}
              </p>
            </div>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between text-[13px] text-muted">
                <span>灰度比例</span>
                <span className="tabular-nums text-ink">{rolloutValue}%</span>
              </div>
              <div className="flex items-center gap-3">
                <Slider
                  className="flex-1"
                  min={0}
                  max={100}
                  step={ROLLOUT_STEP}
                  value={rolloutValue}
                  onChange={(value: number) => setRolloutValue(value)}
                  tooltip={{ formatter: (value?: number) => `${value ?? 0}%` }}
                />
                <InputNumber
                  min={0}
                  max={100}
                  step={ROLLOUT_STEP}
                  value={rolloutValue}
                  addonAfter="%"
                  className="w-[112px]"
                  onChange={(value) => setRolloutValue(typeof value === "number" ? value : 0)}
                />
              </div>
            </div>

            <label className="flex items-center justify-between gap-3 text-[13px] text-muted">
              <span className="flex flex-col leading-5">
                <span className="text-ink">启用该发布</span>
                <span>关闭后客户端不再收到该包（相当于下线本次发布）</span>
              </span>
              <Switch checked={rolloutEnabled} onChange={setRolloutEnabled} />
            </label>

            <p className="rounded-xl border border-line-soft bg-elev px-3 py-2 text-[13px] leading-5 text-muted">
              灰度按设备 cohort 命中，调整后新请求立即生效；已下载的设备不受影响。
            </p>
          </div>
        )}
      </Modal>
    </PageFrame>
  );
}
