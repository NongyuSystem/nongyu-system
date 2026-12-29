import { useThemeTokens } from "@/theme/ThemeProvider";
import { useCallback, useRef, useState, type ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { TabScreenBackground } from "@/components/navigation/TabScreenBackground";
import { ScrollToTopFab, useScrollToTopVisibility } from "@/components/ui/ScrollToTopFab";
import { createThemedStyles } from "@/theme/createThemedStyles";
import { JiaowuListSkeleton } from "./JiaowuListSkeleton";
import { JiaowuErrorView } from "./JiaowuErrorView";
import { JiaowuEmptyView } from "./JiaowuEmptyView";
import { useJiaowuSessionExpired } from "@/modules/jiaowu/auth/sessionExpiredStore";
import type { JiaowuGatedReason } from "@/modules/jiaowu/hooks/useJiaowuQuery";

export type JiaowuPageSearchProps = {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  /** 假延时模拟联网搜索中 */
  searching?: boolean;
};

type JiaowuPageShellProps = {
  title: string;
  children?: ReactNode;
  /** 首次无数据加载 */
  loading?: boolean;
  /** 无数据且失败 */
  error?: boolean;
  /** 失败页文案（如超时校园网提示） */
  errorMessage?: string;
  /** 成功但空列表 */
  empty?: boolean;
  emptyText?: string;
  onRetry?: () => void;
  /**
   * 数据请求是否在飞（页面传 `isFetching`）。
   *
   * 顶栏刷新按钮据此转圈并禁用——含「无缓存首次抓取」阶段；
   * 下拉转圈还要再叠加 `pullRefreshing`，保证两个入口不会同时 loading。
   */
  refreshing?: boolean;
  /** 主动刷新（教务数据不自动刷新，这里是唯一的数据更新入口）；返回 Promise 用于复位下拉转圈 */
  onRefresh?: () => void | Promise<void>;
  contentStyle?: StyleProp<ViewStyle>;
  /** 自定义顶栏右侧 */
  headerRight?: ReactNode;
  /** 传入则展示本地搜索条（加载/错误态不展示） */
  search?: JiaowuPageSearchProps;
  /**
   * 请求被门控（未登录 / 会话过期，压根没发请求）。
   * 置位时**优先**渲染重登入口，不能停在骨架屏。
   */
  isGated?: boolean;
  /** 门控原因：决定主按钮走「去登录」还是「重新登录教务」 */
  gatedReason?: JiaowuGatedReason | null;
};

/**
 * 教务子页壳：渐变背景 + 顶栏返回 + 可选搜索 + RefreshControl + 骨架/失败/空/内容
 */
export function JiaowuPageShell({
  title,
  children,
  loading,
  error,
  errorMessage,
  empty,
  emptyText,
  onRetry,
  refreshing,
  onRefresh,
  contentStyle,
  headerRight,
  search,
  isGated = false,
  gatedReason = null,
}: JiaowuPageShellProps) {
  const styles = useStyles();
  const t = useThemeTokens();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scrollRef = useRef<ScrollView>(null);
  const { visible: showScrollTop, onScroll: onScrollTopVisibility } = useScrollToTopVisibility();
  /** 教务会话过期：失败态换成「重新登录教务」按钮，由用户主动跳转 */
  const sessionExpired = useJiaowuSessionExpired();
  /**
   * 本次刷新是否由「下拉」发起。
   *
   * 下拉与顶栏按钮复用同一个刷新请求：只让发起方转圈，避免顶栏与列表顶部
   * 同时出现两个 loading。转圈跟随本次请求的 Promise 结束而复位——不能用
   * `refreshing` 的翻转载荷当复位条件：首次抓取期间它可能一直是 false，会卡死。
   */
  const [pullRefreshing, setPullRefreshing] = useState(false);

  const onPullRefresh = useCallback(() => {
    setPullRefreshing(true);
    void Promise.resolve(onRefresh?.()).finally(() => setPullRefreshing(false));
  }, [onRefresh]);

  const onPressScrollTop = useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    void onRefresh?.();
  }, [onRefresh]);

  /** 顶栏刷新按钮是否转圈：下拉发起时交给列表顶部转圈，避免两处同时 loading */
  const headerRefreshing = !!refreshing && !pullRefreshing;

  let body: ReactNode = children;
  if (isGated) {
    // 门控态：请求根本没发出，永远等不到结果，必须优先于骨架屏
    body =
      gatedReason === "session-expired" ? (
        <JiaowuErrorView
          message="教务会话已过期，需要重新登录后才能继续使用校内功能"
          primaryActionLabel="重新登录教务"
          onPrimaryAction={() => router.push("/jiaowu-reauth")}
        />
      ) : (
        <JiaowuErrorView
          message="登录农屿账号后才能查看教务数据"
          primaryActionLabel="去登录"
          onPrimaryAction={() => router.push("/login")}
        />
      );
  } else if (loading) {
    body = <JiaowuListSkeleton />;
  } else if (error) {
    body = sessionExpired ? (
      <JiaowuErrorView
        message={errorMessage || "教务会话已过期，需要重新登录后才能继续使用校内功能"}
        primaryActionLabel="重新登录教务"
        onPrimaryAction={() => router.push("/jiaowu-reauth")}
        onRetry={onRetry}
      />
    ) : (
      <JiaowuErrorView onRetry={onRetry} message={errorMessage} />
    );
  } else if (empty) {
    body = <JiaowuEmptyView text={emptyText} />;
  }

  const showSearch = !!search && !loading && !error && !isGated;

  return (
    <View style={[styles.root, { paddingTop: insets.top }]}>
      <TabScreenBackground />

      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="返回"
          onPress={() => router.back()}
          style={styles.backBtn}
          hitSlop={8}
        >
          <Ionicons name="chevron-back" size={22} color={t.color.brand} />
        </Pressable>
        <Text style={styles.title} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.headerRight}>
          {headerRight}
          {/* 主动刷新入口：教务数据不再自动刷新，这里必须常驻（门控态除外） */}
          {onRefresh && !isGated ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="刷新"
              accessibilityState={{ disabled: !!refreshing, busy: !!refreshing }}
              disabled={!!refreshing}
              hitSlop={8}
              onPress={onRefresh}
              style={({ pressed }) => [styles.refreshBtn, pressed && styles.refreshBtnPressed]}
            >
              {headerRefreshing ? (
                <ActivityIndicator size="small" color={t.color.brand} />
              ) : (
                <Ionicons name="refresh" size={20} color={t.color.brand} />
              )}
            </Pressable>
          ) : null}
        </View>
      </View>

      {showSearch && search ? (
        <View style={styles.searchWrap}>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={16} color={t.color.textSecondary} />
            <TextInput
              value={search.value}
              onChangeText={search.onChangeText}
              placeholder={search.placeholder}
              placeholderTextColor={t.color.textSecondary}
              accessibilityLabel={search.placeholder}
              returnKeyType="search"
              maxLength={64}
              style={styles.searchInput}
              clearButtonMode="while-editing"
            />
            {search.searching ? <ActivityIndicator size="small" color={t.color.brand} /> : null}
            {search.value.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="清空搜索"
                hitSlop={8}
                onPress={() => search.onChangeText("")}
              >
                <Ionicons name="close-circle" size={16} color={t.color.textSecondary} />
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}

      <View style={styles.listHost}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, contentStyle]}
          keyboardShouldPersistTaps="handled"
          onScroll={onScrollTopVisibility}
          scrollEventThrottle={16}
          refreshControl={
            // 门控态没有可刷新的请求，别给一个空转的转圈
            onRefresh && !isGated ? (
              <RefreshControl
                // 只有下拉发起的那次刷新才让列表顶部转圈（顶栏按钮另有转圈）
                refreshing={!!refreshing && pullRefreshing}
                onRefresh={onPullRefresh}
                tintColor={t.color.brand}
                colors={[t.color.brand]}
              />
            ) : undefined
          }
        >
          {body}
        </ScrollView>
        <ScrollToTopFab visible={showScrollTop} onPress={onPressScrollTop} placement="stack" />
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((t) => ({
  root: {
    flex: 1,
    backgroundColor: "transparent",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: t.space.sm,
    paddingVertical: t.space.sm,
    minHeight: 48,
  },
  backBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  title: {
    flex: 1,
    fontSize: t.fontSize.lg,
    fontWeight: "700",
    color: t.color.brand,
    textAlign: "center",
  },
  headerRight: {
    minWidth: 40,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 4,
  },
  refreshBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "center",
  },
  refreshBtnPressed: {
    opacity: 0.7,
  },
  searchWrap: {
    paddingHorizontal: t.space.md,
    marginBottom: t.space.sm,
  },
  listHost: {
    flex: 1,
  },
  searchBox: {
    height: 40,
    borderRadius: t.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    paddingHorizontal: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: t.fontSize.sm,
    color: t.color.text,
    paddingVertical: 0,
  },
  content: {
    paddingHorizontal: t.space.md,
    paddingBottom: t.space.xl,
    flexGrow: 1,
  },
}));
