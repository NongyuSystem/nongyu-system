import { Pressable, StyleSheet, Text, View } from "react-native";
import { createThemedStyles } from "@/theme/createThemedStyles";

type JiaowuErrorViewProps = {
  message?: string;
  onRetry?: () => void;
  /** 主操作按钮文案（如「重新登录教务」）；不传则只显示「重试」 */
  primaryActionLabel?: string;
  onPrimaryAction?: () => void;
};

/**
 * 教务加载失败态
 *
 * 会话过期时会带一个主操作按钮（`primaryActionLabel`），引导用户主动去重新登录；
 * 「重试」在有主操作时降级为次要按钮。
 */
export function JiaowuErrorView({
  message = "加载失败，请检查网络后重试",
  onRetry,
  primaryActionLabel,
  onPrimaryAction,
}: JiaowuErrorViewProps) {
  const styles = useStyles();
  return (
    <View style={styles.wrap}>
      <Text style={styles.title}>{primaryActionLabel ? "需要重新登录" : "出错了"}</Text>
      <Text style={styles.message}>{message}</Text>
      {onPrimaryAction && primaryActionLabel ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={primaryActionLabel}
          onPress={onPrimaryAction}
          style={({ pressed }) => [styles.btn, pressed && styles.pressed]}
        >
          <Text style={styles.btnText}>{primaryActionLabel}</Text>
        </Pressable>
      ) : null}
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          style={({ pressed }) => [
            primaryActionLabel ? styles.btnSecondary : styles.btn,
            pressed && styles.pressed,
          ]}
        >
          <Text style={primaryActionLabel ? styles.btnSecondaryText : styles.btnText}>重试</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = createThemedStyles((t) => ({
  wrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: t.space.xl,
    gap: t.space.sm,
  },
  title: {
    fontSize: t.fontSize.lg,
    fontWeight: "700",
    color: t.color.text,
  },
  message: {
    fontSize: t.fontSize.md,
    color: t.color.textSecondary,
    textAlign: "center",
    lineHeight: 22,
  },
  btn: {
    marginTop: t.space.sm,
    backgroundColor: t.color.brand,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm + 2,
    borderRadius: t.radius.md,
  },
  btnSecondary: {
    marginTop: t.space.sm,
    paddingHorizontal: t.space.lg,
    paddingVertical: t.space.sm + 2,
    borderRadius: t.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
  },
  btnSecondaryText: {
    color: t.color.textSecondary,
    fontWeight: "500",
    fontSize: t.fontSize.md,
  },
  pressed: {
    opacity: 0.8,
  },
  btnText: {
    color: t.color.onBrand,
    fontWeight: "600",
    fontSize: t.fontSize.md,
  },
}));
