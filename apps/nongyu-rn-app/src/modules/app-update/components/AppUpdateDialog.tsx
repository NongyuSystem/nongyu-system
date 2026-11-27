/**
 * 壳子更新弹窗（仅 Android）
 *
 * 视觉沿用全局确认框（src/components/ui/confirm/AppConfirmHost.tsx）：
 * 居中卡片 + 墨绿蒙层 + 顶缘品牌细条，保证与既有弹窗一致。
 *
 * 强更语义：`forceUpdate` 为真时不提供「稍后」「忽略此版本」，
 * 返回键也不关（只能去安装），避免用户被卡在旧壳子上。
 *
 * @module modules/app-update/components/AppUpdateDialog
 */

import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { useSessionStore } from "@/stores/session";
import { createThemedStyles } from "@/theme/createThemedStyles";
import { useAppUpdate } from "../useAppUpdate";

/** 字节数 → 「12.3 MB」；未知返回 null */
function formatBytes(bytes: number | null): string | null {
  if (!bytes || bytes <= 0) return null;
  const mb = bytes / 1024 / 1024;
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 主按钮文案：下载中显示百分比，失败后变成「重新下载」 */
function resolvePrimaryLabel(busy: boolean, hasError: boolean, percent: number): string {
  if (busy) return `${percent}%`;
  return hasError ? "重新下载" : "立即更新";
}

export function AppUpdateDialog() {
  const styles = useStyles();
  const {
    info,
    visible,
    phase,
    progress,
    error,
    needsPermission,
    downloadAndInstall,
    dismiss,
    ignoreThisVersion,
    openPermissionSettings,
  } = useAppUpdate();

  if (!info || !visible) return null;

  const busy = phase !== "idle";
  const percent = Math.max(0, Math.min(100, Math.round(progress * 100)));
  // RN 的 width 只接受 `${number}%` 字面量类型，这里断言一次避免 any
  const fillWidth = `${percent}%` as `${number}%`;
  const sizeLabel = formatBytes(info.sizeBytes);

  return (
    <Modal
      visible
      transparent
      animationType="fade"
      statusBarTranslucent
      onRequestClose={() => {
        if (!info.forceUpdate) dismiss();
      }}
    >
      <View style={styles.root}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="关闭"
          style={styles.scrim}
          onPress={() => {
            if (!info.forceUpdate) dismiss();
          }}
        />
        <View style={styles.card} accessibilityRole="alert">
          <View style={styles.brandEdge} />

          <Text style={styles.title}>发现新版本 {info.versionName}</Text>
          <Text style={styles.subtitle}>
            {info.forceUpdate ? "该版本为强制更新，更新后才能继续使用" : "建议更新以获得最新修复"}
            {sizeLabel ? ` · 安装包 ${sizeLabel}` : ""}
          </Text>

          {info.releaseNotes ? (
            <ScrollView
              style={styles.notes}
              contentContainerStyle={styles.notesContent}
              showsVerticalScrollIndicator={false}
            >
              <Text style={styles.notesText}>{info.releaseNotes}</Text>
            </ScrollView>
          ) : null}

          {busy ? (
            <View style={styles.progressBlock}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: fillWidth }]} />
              </View>
              <Text style={styles.progressText}>
                {phase === "downloading" ? `正在下载 ${percent}%` : "正在拉起安装器…"}
              </Text>
            </View>
          ) : null}

          {error ? <Text style={styles.errorText}>{error}</Text> : null}

          {needsPermission && !busy ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="去开启安装未知应用授权"
              onPress={() => void openPermissionSettings()}
              style={({ pressed }) => [styles.permissionBtn, pressed && styles.pressed]}
            >
              <Text style={styles.permissionBtnText}>去开启「安装未知应用」授权</Text>
            </Pressable>
          ) : null}

          <View style={styles.actions}>
            {!info.forceUpdate ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="稍后"
                disabled={busy}
                onPress={dismiss}
                style={({ pressed }) => [
                  styles.btn,
                  styles.btnCancel,
                  pressed && !busy && styles.pressed,
                ]}
              >
                <Text style={styles.btnCancelText}>稍后</Text>
              </Pressable>
            ) : null}
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="立即更新"
              disabled={busy}
              onPress={() => void downloadAndInstall()}
              style={({ pressed }) => [
                styles.btn,
                styles.btnPrimary,
                busy && styles.btnDisabled,
                pressed && !busy && styles.pressed,
              ]}
            >
              <Text style={styles.btnPrimaryText}>
                {resolvePrimaryLabel(busy, !!error, percent)}
              </Text>
            </Pressable>
          </View>

          {!info.forceUpdate ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="忽略此版本"
              disabled={busy}
              onPress={ignoreThisVersion}
              style={({ pressed }) => [styles.ignoreBtn, pressed && !busy && styles.pressed]}
            >
              <Text style={styles.ignoreText}>忽略此版本</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

/**
 * 全局宿主：登录后才挂载，避免在登录页之前拦截用户。
 * 启动静默检查由 useAppUpdate 内的 effect 触发（仅 Android 正式包）。
 */
export function AppUpdateHost() {
  const isAuthenticated = useSessionStore((state) => state.isAuthenticated);
  if (!isAuthenticated) return null;
  return <AppUpdateDialog />;
}

const useStyles = createThemedStyles((t) => ({
  root: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 28,
  },
  scrim: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(27, 43, 27, 0.42)",
  },
  card: {
    width: "100%",
    maxWidth: 340,
    borderRadius: 20,
    backgroundColor: t.color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10, 124, 89, 0.12)",
    paddingHorizontal: 22,
    paddingTop: 22,
    paddingBottom: 16,
    overflow: "hidden",
    shadowColor: "#0A7C59",
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.14,
    shadowRadius: 24,
    elevation: 8,
  },
  /** 顶缘品牌细条：与全局确认框保持同一签名 */
  brandEdge: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    height: 3,
    backgroundColor: t.color.brand,
    opacity: 0.75,
  },
  title: {
    fontSize: 18,
    fontWeight: "700",
    color: t.color.text,
    letterSpacing: 0.2,
  },
  subtitle: {
    marginTop: 8,
    fontSize: 13,
    lineHeight: 19,
    color: t.color.textSecondary,
  },
  notes: {
    marginTop: 14,
    maxHeight: 132,
    borderRadius: t.radius.sm,
    backgroundColor: t.color.brandMuted,
  },
  notesContent: {
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  notesText: {
    fontSize: 13,
    lineHeight: 20,
    color: t.color.text,
  },
  progressBlock: {
    marginTop: 14,
  },
  progressTrack: {
    height: 6,
    borderRadius: t.radius.full,
    backgroundColor: t.color.brandMuted,
    overflow: "hidden",
  },
  progressFill: {
    height: "100%",
    borderRadius: t.radius.full,
    backgroundColor: t.color.brand,
  },
  progressText: {
    marginTop: 8,
    fontSize: 12,
    color: t.color.textSecondary,
    textAlign: "right",
  },
  errorText: {
    marginTop: 12,
    fontSize: 13,
    lineHeight: 19,
    color: t.color.danger,
  },
  permissionBtn: {
    marginTop: 12,
    minHeight: 40,
    borderRadius: t.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.brand,
    backgroundColor: t.color.brandMuted,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: t.space.md,
  },
  permissionBtnText: {
    fontSize: 14,
    fontWeight: "600",
    color: t.color.brand,
  },
  actions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 18,
  },
  btn: {
    flex: 1,
    height: 44,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  btnDisabled: {
    opacity: 0.7,
  },
  btnCancel: {
    backgroundColor: t.color.brandMuted,
  },
  btnCancelText: {
    fontSize: 15,
    fontWeight: "600",
    color: t.color.brand,
  },
  btnPrimary: {
    backgroundColor: t.color.brand,
  },
  btnPrimaryText: {
    fontSize: 15,
    fontWeight: "600",
    color: t.color.onBrand,
  },
  ignoreBtn: {
    marginTop: 12,
    minHeight: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  ignoreText: {
    fontSize: 13,
    color: t.color.textSecondary,
  },
  pressed: {
    opacity: 0.86,
  },
}));
