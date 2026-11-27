import { useCallback } from "react";
import { ScrollView, StyleSheet, Switch, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useWebVpnPrefsStore } from "@/modules/settings/store/webvpnPrefStore";
import { setJiaowuTransport } from "nongyu-tool-jiaowu";
import { trackClick } from "@/modules/telemetry";
import { SettingsPageShell } from "../components/SettingsPageShell";
import { createThemedStyles } from "@/theme/createThemedStyles";
import { useThemeTokens } from "@/theme/ThemeProvider";

/**
 * 设置 · 校外访问（WebVPN）。
 *
 * 全局开关，默认关闭。开启后：教务直连不可达时，请求改经
 * `https://webvpn.sicau.edu.cn` 反向代理（需在校内网外使用）。
 *
 * 关闭时立即把传输模式重置为直连，避免"关了还在走代理"。
 */
export function WebVpnSettingsScreen() {
  const insets = useSafeAreaInsets();
  const styles = useStyles();
  const t = useThemeTokens();
  const enabled = useWebVpnPrefsStore((s) => s.webVpnEnabled);
  const setEnabled = useWebVpnPrefsStore((s) => s.setWebVpnEnabled);

  const onToggle = useCallback(
    (value: boolean) => {
      trackClick(value ? "settings_webvpn_on" : "settings_webvpn_off");
      setEnabled(value);
      if (!value) {
        // 关闭即刻回到直连，不等待下一次登录探测
        setJiaowuTransport("direct");
      }
    },
    [setEnabled],
  );

  return (
    <SettingsPageShell title="校外访问">
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + t.space.xl }]}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.card}>
          <View style={styles.row}>
            <View style={styles.rowTextWrap}>
              <Text style={styles.rowTitle}>校外经 WebVPN 访问教务</Text>
              <Text style={styles.rowDesc}>
                开启后，校园网外连不上教务时改走学校 WebVPN 反向代理；留校时仍优先直连。
              </Text>
            </View>
            <Switch
              accessibilityLabel="校外经 WebVPN 访问教务"
              value={enabled}
              onValueChange={onToggle}
              trackColor={{ false: t.color.border, true: t.color.brand }}
              thumbColor={t.color.surface}
            />
          </View>
        </View>

        <Text style={styles.hintTitle}>说明</Text>
        <View style={styles.card}>
          <Text style={styles.hint}>
            1. 默认关闭：不改写任何请求，行为与之前完全一致。{"\n"}
            2. 开启后登录可能要多输一次图形验证码（学校 WebVPN 门户与教务是两套认证）。{"\n"}
            3. 登录状态只在本次运行内有效；重开 App 可能需重新登录教务。{"\n"}
            4. 账号仅限本人使用，自动化频繁请求可能触发学校风控。
          </Text>
        </View>
      </ScrollView>
    </SettingsPageShell>
  );
}

const useStyles = createThemedStyles((t) => ({
  content: {
    paddingTop: t.space.sm,
  },
  card: {
    borderRadius: t.radius.md,
    backgroundColor: t.color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    paddingHorizontal: t.space.md,
    paddingVertical: t.space.sm + 2,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.space.md,
  },
  rowTextWrap: {
    flex: 1,
    gap: 4,
  },
  rowTitle: {
    fontSize: t.fontSize.md,
    fontWeight: "600",
    color: t.color.text,
  },
  rowDesc: {
    fontSize: 12,
    lineHeight: 18,
    color: t.color.textSecondary,
  },
  hintTitle: {
    marginTop: t.space.lg,
    marginBottom: 10,
    marginLeft: 4,
    fontSize: 14,
    fontWeight: "700",
    color: t.color.textSecondary,
  },
  hint: {
    fontSize: 13,
    lineHeight: 21,
    color: t.color.textSecondary,
  },
}));
