import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import * as Application from "expo-application";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { toast } from "@/components/ui/toast";
import { useAppUpdateStore } from "@/modules/app-update";
import { ota } from "@/modules/ota";
import type { OtaBundleInfo } from "@/modules/ota";
import { SettingsPageShell } from "../components/SettingsPageShell";
import { createThemedStyles } from "@/theme/createThemedStyles";
import { useThemeTokens } from "@/theme/ThemeProvider";

/**
 * 展示用应用版本（原生壳）
 */
function resolveAppVersionLabel(): string {
  return Application.nativeApplicationVersion?.trim() || "未知";
}

/**
 * 展示用构建号（Android versionCode / iOS buildNumber）
 */
function resolveBuildLabel(): string {
  return Application.nativeBuildVersion?.trim() || "未知";
}

/**
 * Bundle 标识展示：过长时中段省略，避免撑破行宽
 */
function formatBundleLabel(bundleId: string | null): string {
  const id = bundleId?.trim();
  if (!id) return "基准包";
  if (id.length <= 16) return id;
  return `${id.slice(0, 8)}…${id.slice(-4)}`;
}

type VersionInfoCardProps = {
  appVersion: string;
  buildNumber: string;
  channel: string;
  bundleLabel: string;
  statusLabel: string;
};

/**
 * 版本信息卡片
 */
function VersionInfoCard({
  appVersion,
  buildNumber,
  channel,
  bundleLabel,
  statusLabel,
}: VersionInfoCardProps) {
  const styles = useStyles();
  return (
    <>
      <Text style={styles.sectionTitle}>当前版本 · OTA 首版验收</Text>
      <View style={styles.card}>
        <InfoRow label="应用版本" value={appVersion} />
        <View style={styles.divider} />
        <InfoRow label="构建号" value={buildNumber} />
        <View style={styles.divider} />
        <InfoRow label="更新通道" value={channel} />
        <View style={styles.divider} />
        <InfoRow label="当前 Bundle" value={bundleLabel} />
        <View style={styles.divider} />
        <InfoRow label="热更状态" value={statusLabel} />
      </View>
    </>
  );
}

function InfoRow({ label, value }: { label: string; value: string }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

/** 未启用热更时的说明文案 */
function DisabledHint() {
  const styles = useStyles();
  const reason =
    ota.disabledReason === "native-unavailable"
      ? "当前安装包未包含 OTA 原生模块，请安装含 @hot-updater/expo 插件重新构建的壳。"
      : "未配置 OTA 服务地址：请在 .env 设置 EXPO_PUBLIC_OTA_BASE_URL 后重新打壳。";
  return <Text style={styles.hint}>{reason}</Text>;
}

/**
 * 设置 · 版本：查看当前版本并主动检查更新。
 *
 * 说明：热更新走自建 OTA（hot-updater），版本信息来源为
 * bundleId / channel / 下载完成状态；OTA 未配置时安全降级，不影响 App 启动。
 */
export function VersionSettingsScreen() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const t = useThemeTokens();
  const [checking, setChecking] = useState(false);
  const [checkingShell, setCheckingShell] = useState(false);
  const [bundleInfo, setBundleInfo] = useState<OtaBundleInfo>(() => ota.getBundleInfo());

  const refreshBundleInfo = useCallback(() => {
    setBundleInfo(ota.getBundleInfo());
  }, []);

  const handleCheck = useCallback(async () => {
    if (checking) return;
    if (!ota.enabled) {
      toast.info("当前环境未启用热更新");
      return;
    }
    if (__DEV__) {
      toast.info("开发环境默认不检查热更新，请使用正式包验证");
      return;
    }
    setChecking(true);
    try {
      const outcome = await ota.checkAndDownload();
      switch (outcome.status) {
        case "up-to-date":
          toast.success("已是最新版本");
          break;
        case "downloaded":
          toast.success(
            outcome.shouldForceUpdate ? "已下载更新，请重启 App 生效" : "已下载更新，下次启动生效",
          );
          break;
        case "disabled":
          toast.info("当前环境未启用热更新");
          break;
        default:
          toast.error(outcome.message);
      }
    } finally {
      refreshBundleInfo();
      setChecking(false);
    }
  }, [checking, refreshBundleInfo]);

  /**
   * 手动检查壳子（APK）更新：与启动时的静默检查共用同一套 store/弹窗，
   * 有新版本时全局弹窗会自己出现，这里只负责「已是最新 / 失败」的提示。
   */
  const handleCheckShell = useCallback(async () => {
    if (checkingShell) return;
    if (Platform.OS !== "android") {
      toast.info("安装包更新仅支持 Android");
      return;
    }
    setCheckingShell(true);
    try {
      const info = await useAppUpdateStore.getState().check();
      if (info) return;
      const { error } = useAppUpdateStore.getState();
      if (error) {
        toast.error(error);
        return;
      }
      toast.success("当前壳子已是最新版本");
    } finally {
      setCheckingShell(false);
    }
  }, [checkingShell]);

  const statusLabel = bundleInfo.downloaded ? "已下载，重启后生效" : "已是最新";

  return (
    <SettingsPageShell title="版本">
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + t.space.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <VersionInfoCard
          appVersion={resolveAppVersionLabel()}
          buildNumber={resolveBuildLabel()}
          channel={ota.enabled ? (bundleInfo.channel ?? "未知") : "未启用"}
          bundleLabel={ota.enabled ? formatBundleLabel(bundleInfo.bundleId) : "未启用"}
          statusLabel={ota.enabled ? statusLabel : "未启用"}
        />

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="检查更新"
          disabled={checking}
          onPress={() => void handleCheck()}
          style={({ pressed }) => [
            styles.checkBtn,
            checking && styles.checkBtnDisabled,
            pressed && !checking && styles.pressed,
          ]}
        >
          {checking ? (
            <ActivityIndicator color={t.color.onBrand} />
          ) : (
            <Text style={styles.checkBtnText}>检查更新</Text>
          )}
        </Pressable>

        {ota.enabled ? (
          <Text style={styles.hint}>
            热更新默认静默下载，完全退出 App 后再次打开生效。启动时会自动检查一次。
          </Text>
        ) : (
          <DisabledHint />
        )}

        <Text style={[styles.sectionTitle, styles.shellSectionTitle]}>安装包更新（壳子）</Text>
        <View style={styles.card}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="检查壳子更新"
            disabled={checkingShell}
            onPress={() => void handleCheckShell()}
            style={({ pressed }) => [styles.row, pressed && !checkingShell && styles.pressed]}
          >
            <Text style={styles.rowLabel}>检查壳子更新</Text>
            {checkingShell ? (
              <ActivityIndicator color={t.color.brand} />
            ) : (
              <Text style={styles.rowValue}>
                {Platform.OS === "android" ? "查找新版本" : "仅 Android"}
              </Text>
            )}
          </Pressable>
        </View>
        <Text style={styles.hint}>
          壳子更新会下载新的安装包并拉起系统安装器；热更新只替换 JS 资源，二者互不影响。
        </Text>
      </ScrollView>
    </SettingsPageShell>
  );
}

const useStyles = createThemedStyles((t) => ({
  content: {
    paddingTop: t.space.sm,
  },
  sectionTitle: {
    marginBottom: 10,
    marginLeft: 4,
    fontSize: 14,
    fontWeight: "700",
    color: t.color.textSecondary,
  },
  /** 「安装包更新」分节：与上方热更新卡片留出间距 */
  shellSectionTitle: {
    marginTop: t.space.lg,
  },
  card: {
    borderRadius: t.radius.md,
    backgroundColor: t.color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    overflow: "hidden",
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: t.space.md,
    paddingHorizontal: t.space.md,
    paddingVertical: 14,
  },
  rowLabel: {
    fontSize: t.fontSize.md,
    fontWeight: "600",
    color: t.color.text,
  },
  rowValue: {
    flexShrink: 1,
    fontSize: t.fontSize.md,
    color: t.color.textSecondary,
    textAlign: "right",
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: t.color.border,
    marginLeft: t.space.md,
  },
  checkBtn: {
    marginTop: t.space.lg,
    minHeight: 48,
    borderRadius: t.radius.md,
    backgroundColor: t.color.brand,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: t.space.md,
  },
  checkBtnDisabled: {
    opacity: 0.7,
  },
  checkBtnText: {
    fontSize: t.fontSize.md,
    fontWeight: "600",
    color: t.color.onBrand,
  },
  pressed: {
    opacity: 0.88,
  },
  hint: {
    marginTop: t.space.md,
    marginHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
    color: t.color.textSecondary,
  },
}));
