import { HolderOutlined, ReloadOutlined } from "@ant-design/icons";
import { Button } from "antd";

export function KpiCard({
  title,
  value,
  hint,
  hintTitle,
  loading,
  error,
  layoutEditable = true,
  onRetry,
}: {
  title: string;
  value: number | null;
  hint: string;
  /** 口径说明，悬停可见 */
  hintTitle?: string;
  loading: boolean;
  error: string | null;
  /** 窄屏禁拖时隐藏手柄，避免误导 */
  layoutEditable?: boolean;
  /** 只重试这一张卡依赖的数据；失败卡提供后可原地恢复 */
  onRetry?: () => void;
}) {
  return (
    <div className="ny-glass flex h-full min-h-0 flex-col rounded-2xl p-3.5">
      <div
        className={
          layoutEditable
            ? "dashboard-drag-handle flex min-h-9 cursor-grab items-center gap-2 rounded-lg px-0.5 active:cursor-grabbing"
            : "flex min-h-9 items-center gap-2 px-0.5"
        }
        title={layoutEditable ? "按住标题拖动卡片" : undefined}
      >
        {layoutEditable ? (
          <HolderOutlined className="shrink-0 text-sm text-muted" aria-hidden />
        ) : null}
        <p className="text-[13px] font-semibold text-muted">{title}</p>
      </div>
      <div className="mt-2 flex flex-1 flex-col justify-center">
        {error ? (
          <div className="flex flex-col items-start gap-1.5">
            <p className="text-[13px] text-amber-800">{error}</p>
            {onRetry ? (
              <Button
                className="dashboard-no-drag"
                size="small"
                icon={<ReloadOutlined />}
                onClick={onRetry}
              >
                重试
              </Button>
            ) : null}
          </div>
        ) : loading ? (
          <p className="text-[13px] text-muted">加载中…</p>
        ) : (
          <>
            <p className="text-[28px] font-semibold leading-8 tracking-tight tabular-nums text-ink sm:text-[32px] sm:leading-9">
              {value === null ? "—" : value.toLocaleString("zh-CN")}
            </p>
            <p className="mt-1 text-[12px] leading-4 text-muted" title={hintTitle}>
              {hint}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
