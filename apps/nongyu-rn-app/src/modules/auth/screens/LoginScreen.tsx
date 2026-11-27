import { useThemeTokens } from "@/theme/ThemeProvider";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { router } from "expo-router";
import { AppLinearGradient } from "@/components/ui/AppLinearGradient";
import { JiaowuLoginForm } from "@/modules/jiaowu/components/JiaowuLoginForm";
import { guestGreeting } from "@/modules/mine/constants/avatar";
import { resolveLaunchHref } from "@/modules/settings/utils/resolveLaunchHref";
import { createThemedStyles } from "@/theme/createThemedStyles";

/**
 * 登录页欢迎语：时段问候 + 固定副文案
 */
function buildLoginWelcome(): string {
  return `${guestGreeting()}，很高兴在120岁的川农和可爱的你在农屿相遇，请你使用川农统一认证账号登录农屿`;
}

/**
 * 全局登录页：只保留「川农统一认证」一条登录路径。
 *
 * 农屿自有登录体系（学号 + 农屿密码）已于 2026-11-01 撤下：
 * 详见 docs/versions/农屿自有登录-尝试记录与后续方案.md
 * 恢复时把 `农屿登录` 板块与新接口一起加回（后端有 feature flag 控制）。
 */
export function LoginScreen() {
  const styles = useStyles();
  const t = useThemeTokens();
  const insets = useSafeAreaInsets();
  const welcome = buildLoginWelcome();

  return (
    <AppLinearGradient
      colors={[t.color.primaryContainer, "rgba(250, 251, 250, 0.94)", t.color.background]}
      locations={[0, 0.42, 0.82]}
      start={{ x: 0.1, y: 0 }}
      end={{ x: 0.7, y: 1 }}
      style={styles.root}
    >
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={[
            styles.content,
            {
              paddingTop: insets.top + 48,
              paddingBottom: insets.bottom + t.space.xl,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.welcome}>
            <Text style={styles.welcomeText}>{welcome}</Text>
          </View>

          <JiaowuLoginForm
            onSuccess={() => {
              router.replace(resolveLaunchHref());
            }}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </AppLinearGradient>
  );
}

const useStyles = createThemedStyles((t) => ({
  root: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  content: {
    flexGrow: 1,
    paddingHorizontal: 28,
  },
  welcome: {
    marginBottom: 40,
  },
  welcomeText: {
    fontSize: 22,
    fontWeight: "600",
    color: t.color.text,
    letterSpacing: 0.2,
    lineHeight: 34,
  },
}));
