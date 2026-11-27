import { useThemeTokens } from "@/theme/ThemeProvider";
import { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { setJiaowuTransport } from "nongyu-tool-jiaowu";
import { toast } from "@/components/ui/toast";
import { createThemedStyles } from "@/theme/createThemedStyles";
import {
  performJiaowuLogin,
  performPhoneJiaowuLogin,
  performWebVpnPortalLogin,
} from "@/modules/jiaowu/auth/performJiaowuLogin";
import {
  bridgeGetJiaowuCaptcha,
  bridgeGetWebVpnPortalCaptcha,
  bridgePrepareJiaowuTransport,
  bridgeSendJiaowuSmsCode,
} from "@/modules/jiaowu/auth/jiaowuSession";
import { trackClick } from "@/modules/telemetry";
import { useWebVpnPrefsStore } from "@/modules/settings/store/webvpnPrefStore";

type JiaowuLoginFormProps = {
  /** 登录成功回调 */
  onSuccess?: () => void;
  /** 紧凑模式（嵌入教务首页） */
  compact?: boolean;
};

/** 登录方式：学号密码（+图形码） / 手机号短信（发码前仍需图形码） */
type LoginMethod = "password" | "phone";

const STUDENT_ID_RE = /^\d{9}$/;
const PHONE_RE = /^1\d{10}$/;
/** 短信验证码倒计时（秒） */
const SMS_COUNTDOWN_SEC = 60;

/**
 * 教务登录表单（全局登录页与教务页内共用）
 *
 * 教务系统自 2026-10-23 起取消首页账号密码登录，只能走学校统一身份认证（CAS）；
 * 这里提供两条等价路径：
 * 1. 学号 + 密码 + 图形验证码；
 * 2. 手机号 + 短信验证码（**发短信前仍需一次图形验证码**，平台要求）。
 *
 * 视觉沿用原登录页（下划线输入 + 单一主按钮），不采用 test 分支的多 tab 胶囊样式。
 */
export function JiaowuLoginForm({ onSuccess, compact }: JiaowuLoginFormProps) {
  const styles = useStyles();
  const t = useThemeTokens();
  const queryClient = useQueryClient();

  const [method, setMethod] = useState<LoginMethod>("password");
  const [studentId, setStudentId] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [phone, setPhone] = useState("");
  const [smsCode, setSmsCode] = useState("");
  const [smsSending, setSmsSending] = useState(false);
  const [smsCountdown, setSmsCountdown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [idError, setIdError] = useState<string | null>(null);
  const [statusText, setStatusText] = useState("");
  /** 统一身份认证图形验证码（一次性，失败必须换图） */
  const [captcha, setCaptcha] = useState<{ uuid: string; image: string } | null>(null);
  const [captchaCode, setCaptchaCode] = useState("");
  const [captchaLoading, setCaptchaLoading] = useState(false);
  /** 当前传输：直连 / 经 WebVPN（受「校外访问」全局开关控制，默认直连） */
  const [transport, setTransport] = useState<"direct" | "webvpn">("direct");
  /** WebVPN 模式下：先门户验证码，再教务验证码 */
  const [vpnStage, setVpnStage] = useState<"portal" | "jiaowu">("portal");
  /** 校外访问开关（与设置页共用同一个 MMKV 偏好；登录时选择即决定登录后的传输方式） */
  const webVpnEnabled = useWebVpnPrefsStore((s) => s.webVpnEnabled);
  const setWebVpnEnabled = useWebVpnPrefsStore((s) => s.setWebVpnEnabled);

  const canSubmit = !submitting;

  const onChangeStudentId = (value: string) => {
    setStudentId(value);
    if (idError) setIdError(null);
  };

  /** 取一张新验证码（门户 / 教务两张不同 appid），进入、点图刷新、失败后都会调用 */
  const refreshCaptcha = useCallback(async (stage: "direct" | "portal" | "jiaowu" = "direct") => {
    setCaptchaLoading(true);
    try {
      const res =
        stage === "portal" ? await bridgeGetWebVpnPortalCaptcha() : await bridgeGetJiaowuCaptcha();
      if (res.success) {
        setCaptcha(res.result);
        setCaptchaCode("");
      } else {
        setCaptcha(null);
        toast.error("验证码获取失败", { description: res.message });
      }
    } finally {
      setCaptchaLoading(false);
    }
  }, []);

  // 进入表单：先按全局开关决定传输方式，再取对应验证码
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const mode = await bridgePrepareJiaowuTransport();
      if (cancelled) return;
      setTransport(mode);
      setVpnStage("portal");
      await refreshCaptcha(mode === "webvpn" ? "portal" : "direct");
    })();
    return () => {
      cancelled = true;
    };
  }, [refreshCaptcha]);

  // 短信倒计时
  useEffect(() => {
    if (smsCountdown <= 0) return;
    const timer = setTimeout(() => setSmsCountdown((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(timer);
  }, [smsCountdown]);

  /**
   * 校外访问（WebVPN）开关。
   *
   * 与设置页共用同一个 MMKV 偏好；改动后立即重新选择传输并换对应的验证码，
   * 登录成功后该状态一直生效（请求层按模块级 transport 走代理）。
   */
  const onToggleWebVpn = useCallback(
    async (value: boolean) => {
      trackClick(value ? "login_webvpn_on" : "login_webvpn_off");
      setWebVpnEnabled(value);
      setStatusText("");
      setVpnStage("portal");
      if (!value) {
        // 关闭即刻回到直连，避免"关了还在走代理"
        setJiaowuTransport("direct");
        setTransport("direct");
        await refreshCaptcha("direct");
        return;
      }
      const mode = await bridgePrepareJiaowuTransport();
      setTransport(mode);
      await refreshCaptcha(mode === "webvpn" ? "portal" : "direct");
    },
    [refreshCaptcha, setWebVpnEnabled],
  );

  /** 切换登录方式：验证码与错误态一并重置 */
  const switchMethod = (next: LoginMethod) => {
    if (next === method || submitting) return;
    if (next === "phone" && transport === "webvpn") {
      toast.info("校外模式下请使用学号密码登录", {
        description: "WebVPN 门户需要先按学号密码完成一次认证",
      });
      return;
    }
    setMethod(next);
    setStatusText("");
    setCaptchaCode("");
    setIdError(null);
  };

  /** 学号 + 密码 + 图形码登录 */
  const handleSubmitPassword = async () => {
    trackClick("jiaowu_login");
    if (submitting) return;
    if (!STUDENT_ID_RE.test(studentId.trim())) {
      setIdError("学号需为 9 位数字");
      toast.error("学号需为 9 位数字");
      return;
    }
    if (!password.trim()) {
      toast.error("请输入川农统一认证密码");
      return;
    }
    if (!captcha) {
      toast.error("验证码未加载，请点图重试");
      void refreshCaptcha(transport === "webvpn" ? "portal" : "direct");
      return;
    }
    if (!captchaCode.trim()) {
      toast.error("请输入图形验证码");
      return;
    }

    setSubmitting(true);
    const viaPortal = transport === "webvpn" && vpnStage === "portal";
    setStatusText(viaPortal ? "正在登录 WebVPN…" : "正在验证…");
    try {
      const result = viaPortal
        ? await performWebVpnPortalLogin({
            studentId,
            password,
            captchaCode,
            captchaUuid: captcha.uuid,
            queryClient,
          })
        : await performJiaowuLogin({
            studentId,
            password,
            captchaCode,
            captchaUuid: captcha.uuid,
            queryClient,
          });
      if (!result.ok) {
        setStatusText("");
        // 门户已登录，但教务还要一次验证码：切到教务验证码再提交
        if (result.needJiaowuCaptcha) {
          setVpnStage("jiaowu");
          toast.info("WebVPN 已登录", { description: "请再输入一次教务验证码" });
          void refreshCaptcha("jiaowu");
          return;
        }
        toast.error("登录失败", {
          description: result.message || "请检查学号、统一认证密码与验证码",
        });
        // 验证码一次性：失败后必须换图，否则用户会反复提交同一张废图
        if (result.needRefreshCaptcha !== false) {
          void refreshCaptcha(
            transport === "webvpn" && vpnStage === "portal" ? "portal" : "direct",
          );
        }
        return;
      }
      setStatusText("");
      toast.success("感谢你使用农屿");
      onSuccess?.();
    } finally {
      setSubmitting(false);
    }
  };

  /** 发送短信验证码（平台要求先过一次图形验证码） */
  const handleSendSmsCode = async () => {
    if (smsSending || smsCountdown > 0 || submitting) return;
    if (!PHONE_RE.test(phone.trim())) {
      toast.error("请输入正确的手机号");
      return;
    }
    if (!captcha) {
      toast.error("验证码未加载，请点图重试");
      void refreshCaptcha(transport === "webvpn" ? "portal" : "direct");
      return;
    }
    if (!captchaCode.trim()) {
      toast.error("请先输入图形验证码");
      return;
    }

    setSmsSending(true);
    try {
      const res = await bridgeSendJiaowuSmsCode({
        phone: phone.trim(),
        captchaCode,
        captchaUuid: captcha.uuid,
      });
      if (!res.success) {
        toast.error("验证码发送失败", { description: res.message });
        if (res.needRefreshCaptcha !== false)
          void refreshCaptcha(transport === "webvpn" ? "portal" : "direct");
        return;
      }
      setSmsCountdown(SMS_COUNTDOWN_SEC);
      toast.success("验证码已发送", { description: "请查看手机短信" });
    } finally {
      setSmsSending(false);
    }
  };

  /** 手机号 + 短信验证码登录 */
  const handleSubmitPhone = async () => {
    trackClick("jiaowu_login_phone");
    if (submitting) return;
    if (!PHONE_RE.test(phone.trim())) {
      toast.error("请输入正确的手机号");
      return;
    }
    if (!smsCode.trim()) {
      toast.error("请输入短信验证码");
      return;
    }

    setSubmitting(true);
    setStatusText("正在验证…");
    try {
      const result = await performPhoneJiaowuLogin({
        phone: phone.trim(),
        smsCode: smsCode.trim(),
        queryClient,
      });
      if (!result.ok) {
        setStatusText("");
        toast.error("登录失败", {
          description: result.message || "请检查手机号与短信验证码",
        });
        if (result.needRefreshCaptcha !== false)
          void refreshCaptcha(transport === "webvpn" ? "portal" : "direct");
        return;
      }
      setStatusText("");
      toast.success("感谢你使用农屿");
      onSuccess?.();
    } finally {
      setSubmitting(false);
    }
  };

  /** 图形验证码输入框 + 可点图片（两种方式共用） */
  const renderCaptchaField = (variant: "line" | "compact") => {
    const inputStyle = variant === "compact" ? styles.inputCompact : styles.inputLine;
    return (
      <>
        <View style={variant === "compact" ? styles.captchaRow : styles.captchaFieldRow}>
          <TextInput
            style={[inputStyle, styles.captchaLineInput]}
            placeholder="图形验证码"
            placeholderTextColor={
              variant === "compact" ? t.color.textSecondary : "rgba(66, 73, 69, 0.45)"
            }
            autoCapitalize="none"
            autoCorrect={false}
            value={captchaCode}
            onChangeText={setCaptchaCode}
            editable={!submitting}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="刷新验证码"
            onPress={() =>
              void refreshCaptcha(
                transport === "webvpn" && vpnStage === "portal" ? "portal" : "direct",
              )
            }
            disabled={captchaLoading || submitting}
            style={styles.captchaImageBtn}
          >
            {captchaLoading || !captcha ? (
              <ActivityIndicator color={t.color.textSecondary} />
            ) : (
              <Image source={{ uri: captcha.image }} style={styles.captchaImage} />
            )}
          </Pressable>
        </View>
        <Text style={styles.captchaHint}>看不清可点图刷新；验证码每次使用后失效</Text>
      </>
    );
  };

  if (compact) {
    return (
      <View style={[styles.wrap, styles.compact]}>
        <Text style={styles.compactTitle}>登录后解锁成绩、考试等服务</Text>
        <TextInput
          style={styles.inputCompact}
          placeholder="学号"
          placeholderTextColor={t.color.textSecondary}
          autoCapitalize="none"
          autoCorrect={false}
          keyboardType="number-pad"
          value={studentId}
          onChangeText={onChangeStudentId}
          editable={!submitting}
        />
        {idError ? <Text style={styles.errTip}>{idError}</Text> : null}
        <TextInput
          style={styles.inputCompact}
          placeholder="川农统一认证密码"
          placeholderTextColor={t.color.textSecondary}
          secureTextEntry={!showPassword}
          value={password}
          onChangeText={setPassword}
          editable={!submitting}
        />
        {renderCaptchaField("compact")}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="登录"
          disabled={submitting}
          onPress={handleSubmitPassword}
          style={({ pressed }) => [
            styles.buttonCompact,
            pressed && styles.pressed,
            submitting && styles.disabled,
          ]}
        >
          {submitting ? (
            <ActivityIndicator color={t.color.onBrand} />
          ) : (
            <Text style={styles.buttonText}>登录</Text>
          )}
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      {transport === "webvpn" ? (
        <View style={styles.vpnBanner}>
          <Ionicons name="globe-outline" size={14} color={t.color.brand} />
          <Text style={styles.vpnBannerText}>
            {vpnStage === "portal"
              ? "校外模式：先登录学校 WebVPN 门户"
              : "校外模式：WebVPN 已登录，请再输一次教务验证码"}
          </Text>
        </View>
      ) : null}

      {/* 校外访问开关：登录时选择即决定登录后的传输方式（与设置页共用偏好） */}
      <View style={styles.vpnSwitchRow}>
        <View style={styles.vpnSwitchTextWrap}>
          <Text style={styles.vpnSwitchTitle}>校外访问（WebVPN）</Text>
          <Text style={styles.vpnSwitchDesc}>校园网外连不上教务时，改经学校 WebVPN 登录</Text>
        </View>
        <Switch
          accessibilityLabel="校外访问（WebVPN）"
          value={webVpnEnabled}
          onValueChange={(value) => void onToggleWebVpn(value)}
          trackColor={{ false: t.color.border, true: t.color.brand }}
          thumbColor={t.color.surface}
          disabled={submitting}
        />
      </View>

      {/* 登录方式切换：沿用下划线风格，不用胶囊 tab */}
      <View style={styles.methodRow}>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: method === "password" }}
          onPress={() => switchMethod("password")}
          style={[styles.methodBtn, method === "password" && styles.methodBtnActive]}
        >
          <Text style={[styles.methodText, method === "password" && styles.methodTextActive]}>
            学号密码
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="tab"
          accessibilityState={{ selected: method === "phone" }}
          onPress={() => switchMethod("phone")}
          style={[styles.methodBtn, method === "phone" && styles.methodBtnActive]}
        >
          <Text style={[styles.methodText, method === "phone" && styles.methodTextActive]}>
            手机验证码
          </Text>
        </Pressable>
      </View>

      {method === "password" ? (
        <>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>学号</Text>
            <TextInput
              style={[styles.inputLine, idError ? styles.inputLineError : null]}
              placeholder="9 位数字学号"
              placeholderTextColor="rgba(66, 73, 69, 0.45)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="number-pad"
              maxLength={9}
              value={studentId}
              onChangeText={onChangeStudentId}
              editable={!submitting}
            />
            {idError ? <Text style={styles.errTip}>{idError}</Text> : null}
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>川农统一认证密码</Text>
            <View style={styles.passwordRow}>
              <TextInput
                style={[styles.inputLine, styles.passwordInput]}
                placeholder="川农统一认证密码"
                placeholderTextColor="rgba(66, 73, 69, 0.45)"
                secureTextEntry={!showPassword}
                value={password}
                onChangeText={setPassword}
                editable={!submitting}
                onSubmitEditing={handleSubmitPassword}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={showPassword ? "隐藏密码" : "显示密码"}
                hitSlop={8}
                onPress={() => setShowPassword((v) => !v)}
                style={styles.eyeBtn}
              >
                <Ionicons
                  name={showPassword ? "eye-off-outline" : "eye-outline"}
                  size={20}
                  color={t.color.textSecondary}
                />
              </Pressable>
            </View>
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>图形验证码</Text>
            {renderCaptchaField("line")}
          </View>
        </>
      ) : (
        <>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>手机号</Text>
            <TextInput
              style={styles.inputLine}
              placeholder="与统一身份认证绑定的手机号"
              placeholderTextColor="rgba(66, 73, 69, 0.45)"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="phone-pad"
              maxLength={11}
              value={phone}
              onChangeText={setPhone}
              editable={!submitting}
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>图形验证码</Text>
            {renderCaptchaField("line")}
          </View>

          <View style={styles.field}>
            <Text style={styles.fieldLabel}>短信验证码</Text>
            <View style={styles.captchaFieldRow}>
              <TextInput
                style={[styles.inputLine, styles.captchaLineInput]}
                placeholder="6 位短信验证码"
                placeholderTextColor="rgba(66, 73, 69, 0.45)"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="number-pad"
                maxLength={8}
                value={smsCode}
                onChangeText={setSmsCode}
                editable={!submitting}
                onSubmitEditing={handleSubmitPhone}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="获取短信验证码"
                disabled={smsSending || smsCountdown > 0 || submitting}
                onPress={() => void handleSendSmsCode()}
                style={[
                  styles.sendCodeBtn,
                  (smsSending || smsCountdown > 0 || submitting) && styles.disabled,
                ]}
              >
                {smsSending ? (
                  <ActivityIndicator color={t.color.brand} />
                ) : (
                  <Text style={styles.sendCodeText}>
                    {smsCountdown > 0 ? `${smsCountdown}s 后重发` : "获取验证码"}
                  </Text>
                )}
              </Pressable>
            </View>
            <Text style={styles.captchaHint}>
              发短信前也需要上面的图形验证码，这是学校统一身份认证平台的要求
            </Text>
          </View>
        </>
      )}

      <Pressable
        accessibilityRole="button"
        accessibilityLabel="进入农屿"
        disabled={!canSubmit}
        onPress={() => void (method === "password" ? handleSubmitPassword() : handleSubmitPhone())}
        style={({ pressed }) => [
          styles.enterBtn,
          pressed && styles.pressed,
          (submitting || !canSubmit) && styles.disabled,
        ]}
      >
        {submitting ? (
          <ActivityIndicator color={t.color.onBrand} />
        ) : (
          <Text style={styles.enterBtnText}>开启农屿之旅</Text>
        )}
      </Pressable>

      {submitting || statusText ? (
        <View style={styles.statusRow}>
          {submitting ? <ActivityIndicator color={t.color.brand} /> : null}
          {statusText ? <Text style={styles.statusText}>{statusText}</Text> : null}
        </View>
      ) : null}

      <Text style={styles.tipsText}>农屿承诺不会在远程保存您的统一认证密码，请放心使用</Text>
    </View>
  );
}

const useStyles = createThemedStyles((t) => ({
  wrap: {
    width: "100%",
  },
  /** 校外访问开关行 */
  vpnSwitchRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.space.md,
    marginBottom: 18,
  },
  vpnSwitchTextWrap: {
    flex: 1,
    gap: 2,
  },
  vpnSwitchTitle: {
    fontSize: 13,
    fontWeight: "600",
    color: t.color.text,
  },
  vpnSwitchDesc: {
    fontSize: 11,
    lineHeight: 16,
    color: t.color.textSecondary,
  },
  /** 校外模式提示条 */
  vpnBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 18,
    paddingVertical: 8,
    paddingHorizontal: 10,
    borderRadius: t.radius.sm,
    backgroundColor: t.color.brandMuted,
  },
  vpnBannerText: {
    flex: 1,
    fontSize: 12,
    color: t.color.brand,
  },
  /** 登录方式切换（下划线风格，与输入框基调一致） */
  methodRow: {
    flexDirection: "row",
    gap: 24,
    marginBottom: 26,
  },
  methodBtn: {
    paddingBottom: 6,
    borderBottomWidth: 2,
    borderBottomColor: "transparent",
  },
  methodBtnActive: {
    borderBottomColor: t.color.brand,
  },
  methodText: {
    fontSize: 15,
    fontWeight: "500",
    color: t.color.textSecondary,
    letterSpacing: 0.4,
  },
  methodTextActive: {
    color: t.color.text,
    fontWeight: "600",
  },
  /** 图形验证码：输入框 + 可点图片 */
  captchaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: t.space.sm,
  },
  captchaFieldRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: t.space.sm,
  },
  captchaLineInput: {
    flex: 1,
  },
  captchaImageBtn: {
    width: 104,
    height: 44,
    borderRadius: t.radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    backgroundColor: t.color.surface,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  captchaImage: {
    width: "100%",
    height: "100%",
    resizeMode: "contain",
  },
  captchaHint: {
    marginTop: 6,
    fontSize: 11,
    color: t.color.textSecondary,
  },
  /** 获取短信验证码：与图形码同高的描边按钮 */
  sendCodeBtn: {
    minWidth: 104,
    height: 44,
    paddingHorizontal: t.space.sm,
    borderRadius: t.radius.sm,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  sendCodeText: {
    fontSize: 13,
    fontWeight: "600",
    color: t.color.brand,
  },
  compact: {
    marginTop: t.space.md,
    padding: t.space.md,
    backgroundColor: t.color.surface,
    borderRadius: t.radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    gap: t.space.sm,
  },
  compactTitle: {
    fontSize: t.fontSize.sm,
    color: t.color.textSecondary,
    marginBottom: 4,
  },
  field: {
    marginBottom: 22,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: "500",
    color: t.color.textSecondary,
    marginBottom: 10,
    letterSpacing: 0.6,
  },
  /** 下划线输入：少边框、少圆角块，偏编辑感 */
  inputLine: {
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: "rgba(10, 124, 89, 0.22)",
    paddingHorizontal: 0,
    paddingVertical: 12,
    fontSize: 17,
    fontWeight: "500",
    color: t.color.text,
  },
  inputLineError: {
    borderBottomColor: t.color.danger,
  },
  inputCompact: {
    backgroundColor: t.color.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: t.color.border,
    borderRadius: t.radius.md,
    paddingHorizontal: t.space.md,
    paddingVertical: 12,
    fontSize: t.fontSize.md,
    color: t.color.text,
  },
  passwordRow: {
    position: "relative",
    justifyContent: "center",
  },
  passwordInput: {
    paddingRight: 40,
  },
  eyeBtn: {
    position: "absolute",
    right: 0,
    height: "100%",
    justifyContent: "center",
    paddingHorizontal: 2,
  },
  errTip: {
    fontSize: 12,
    color: t.color.danger,
    marginTop: 8,
  },
  enterBtn: {
    marginTop: 12,
    height: 50,
    borderRadius: 14,
    backgroundColor: t.color.brand,
    alignItems: "center",
    justifyContent: "center",
  },
  enterBtnText: {
    color: t.color.onBrand,
    fontSize: 16,
    fontWeight: "600",
    letterSpacing: 1.2,
  },
  buttonCompact: {
    marginTop: t.space.sm,
    backgroundColor: t.color.brand,
    paddingVertical: 14,
    borderRadius: t.radius.md,
    alignItems: "center",
    justifyContent: "center",
    minHeight: 48,
  },
  buttonText: {
    color: t.color.onBrand,
    fontSize: t.fontSize.md,
    fontWeight: "600",
  },
  pressed: {
    opacity: 0.88,
  },
  disabled: {
    opacity: 0.45,
  },
  statusRow: {
    marginTop: 18,
    minHeight: 22,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  statusText: {
    fontSize: 13,
    color: t.color.textSecondary,
  },
  tipsText: {
    marginTop: 28,
    fontSize: 12,
    lineHeight: 18,
    color: t.color.textSecondary,
    opacity: 0.55,
    textAlign: "center",
  },
}));
