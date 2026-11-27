-- 侧载 APK 更新（仅 Android，纯侧载，不走应用商店）。
-- 复用已有 app_versions 表，不新建表；新增列全部可空，历史 OTA 记录不受影响。
-- apk_url 为空时接口回退到 download_url，便于老数据直接用 download_url 填 APK 地址。

ALTER TABLE app_versions
  ADD COLUMN apk_url VARCHAR(512) NULL COMMENT 'APK 下载地址（相对 /ota/apk/ 或绝对 URL）' AFTER download_url,
  ADD COLUMN size_bytes BIGINT NULL COMMENT 'APK 字节数，仅供客户端展示' AFTER apk_url,
  ADD COLUMN sha256 CHAR(64) NULL COMMENT 'APK 的 SHA-256（可选，预留校验）' AFTER size_bytes,
  ADD COLUMN min_supported_version_code INT NULL COMMENT '低于该 versionCode 的客户端强制更新' AFTER force_update;