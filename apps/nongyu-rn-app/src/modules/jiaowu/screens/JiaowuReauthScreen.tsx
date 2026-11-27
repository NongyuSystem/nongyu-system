import { useEffect } from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { JiaowuLoginForm } from "@/modules/jiaowu/components/JiaowuLoginForm";
import { clearJiaowuSessionExpired } from "@/modules/jiaowu/auth/sessionExpiredStore";
import { clearJiaowuAspCookie } from "@/storage/mmkv";
import { createThemedStyles } from "@/theme/createThemedStyles";
import { useThemeTokens } from "@/theme/ThemeProvider";

/**
 * 教务会话已过期 · 重新登录页。
 *
 * 进入方式：教务页在会话过期时显示「重新登录教务」按钮，用户点击后跳转进来
 * （过期状态见 modules/jiaowu/auth/sessionExpiredStore.ts）。
 *
 * 为什么不用全局 `/login`：AuthRoot 对"已登录却停在登录页"会立即 replace 走，
 * 所以教务重登必须独立成页；此页只重建教务 ASP 会话，不影响农屿登录态。
 */
export function JiaowuReauthScreen() {
  const styles = useStyles();
  const t = useThemeTokens();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();

  // 过期后本地备份的 ASP Cookie 已不可用，清掉避免下次冷启动又拿着死会话
  useEffect(() => {
    clearJiaowuAspCookie();
  }, []);

  const handleSuccess = () => {
    clearJiaowuSessionExpired();
    // 重新登录成功后让教务相关查询全部重取
    void queryClient.invalidateQueries({ queryKey: ["jiaowu"] });
    if (router.canGoBack()) {
      router.back();
      return;
    }
    router.replace("/(tabs)/home");
  };

  return (
    <View style={[styles.root, { paddingTop: insets.top + t.space.lg }]}>
      <View style={styles.topBar}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          hitSlop={10}
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace("/(tabs)/home");
          }}
          style={styles.backBtn}
        >
          <Ionicons name="chevron-back" size={22} color={t.color.text} />
        </Pressable>
        <Text style={styles.topTitle}>重新登录教务</Text>
        <View style={styles.backBtn} />
      </View>

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + t.space.xl }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.noticeCard}>
          <View style={styles.noticeIcon}>
            <Ionicons name="time-outline" size={20} color={t.color.brand} />
          </View>
          <View style={styles.noticeTextWrap}>
            <Text style={styles.noticeTitle}>教务会话已过期</Text>
            <Text style={styles.noticeDesc}>
              学校教务系统要求每次登录重新输入一次图形验证码，无法自动续期。
              请在此重新登录，成功后会自动回到刚才的页面。
            </Text>
          </View>
        </View>

        <JiaowuLoginForm onSuccess={handleSuccess} />

        <Text style={styles.footHint}>
          若一直提示「未建立会话」，请确认手机已连接校园网后重试。
        </Text>
      </ScrollView>
    </View>
  );
}

const useStyles = createThemedStyles((t) => ({
  root: {
    flex: 1,
    backgroundColor: t.color.background,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: t.space.md,
    paddingBottom: t.space.sm,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: "center",
    justifyContent: "center",
  },
  topTitle: {
    fontSize: t.fontSize.lg,
    fontWeight: "600",
    color: t.color.text,
  },
  content: {
    paddingHorizontal: t.space.lg,
    paddingTop: t.space.md,
  },
  noticeCard: {
    flexDirection: "row",
    gap: t.space.sm,
    padding: t.space.md,
    marginBottom: t.space.xl,
    borderRadius: t.radius.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
  },
  noticeIcon: {
    width: 28,
    height: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  noticeTextWrap: {
    flex: 1,
    gap: 4,
  },
  noticeTitle: {
    fontSize: t.fontSize.md,
    fontWeight: "600",
    color: t.color.text,
  },
  noticeDesc: {
    fontSize: 13,
    lineHeight: 19,
    color: t.color.textSecondary,
  },
  footHint: {
    marginTop: t.space.lg,
    fontSize: 12,
    lineHeight: 18,
    color: t.color.textSecondary,
    textAlign: "center",
  },
}));
