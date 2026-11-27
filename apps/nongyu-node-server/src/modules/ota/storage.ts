import { mkdir, open, readdir, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import type { StorageAdapter } from "@hot-updater/plugin-core";

/**
 * 本地磁盘存储适配器（自建 OTA）。
 *
 * - 文件落在 `OTA_STORAGE_DIR`，由 nginx 以 `OTA_PUBLIC_BASE_URL`（默认 `/ota`）静态提供；
 * - `storageUri` 形如 `nongyu-ota://default/<key>`，与 CLI 侧
 *   `standaloneStorage({ protocol: "nongyu-ota" })` 的 protocol 必须一致；
 * - 只依赖 `node:fs`，不引入对象存储 SDK。
 */

const PROTOCOL = "nongyu-ota";
const BUCKET = "default";
const URI_PREFIX = `${PROTOCOL}://${BUCKET}/`;

type StorageAdapterConfig = {
  /** 本地根目录 */
  rootDir: string;
  /** 下载地址前缀，例如 https://api.example.com/ota 或 /ota */
  publicBaseUrl: string;
};

function keyFromUri(storageUri: string): string {
  if (!storageUri.startsWith(URI_PREFIX)) {
    throw new Error(`无法识别的 storageUri: ${storageUri}`);
  }
  return storageUri.slice(URI_PREFIX.length);
}

function uriFromKey(key: string): string {
  return `${URI_PREFIX}${key}`;
}

function joinRoot(rootDir: string, key: string): string {
  const target = path.resolve(rootDir, key);
  const root = path.resolve(rootDir);
  // 防目录穿越
  if (target !== root && !target.startsWith(root + path.sep)) {
    throw new Error(`非法存储键: ${key}`);
  }
  return target;
}

function contentTypeOf(key: string): string {
  if (key.endsWith(".json")) return "application/json";
  if (key.endsWith(".zip")) return "application/zip";
  if (key.endsWith(".map")) return "application/json";
  if (key.endsWith(".js") || key.endsWith(".hbc")) return "application/javascript";
  if (key.endsWith(".png")) return "image/png";
  return "application/octet-stream";
}

export function createLocalStorageAdapter(config: StorageAdapterConfig): StorageAdapter {
  const { rootDir, publicBaseUrl } = config;
  const normalizedBase = publicBaseUrl.replace(/\/+$/, "");

  return {
    name: "nongyuLocalStorage",
    protocol: PROTOCOL,

    async put({ key, body, contentLength }) {
      const target = joinRoot(rootDir, key);
      await mkdir(path.dirname(target), { recursive: true });
      const bytes = new Uint8Array(await new Response(body).arrayBuffer());
      await writeFile(target, bytes);
      if (contentLength !== undefined && contentLength !== bytes.byteLength) {
        // 只作为健康检查信号，不阻塞写入
        console.warn(
          `[ota] 写入长度与声明不一致 key=${key} 声明=${contentLength} 实际=${bytes.byteLength}`,
        );
      }
      return { storageUri: uriFromKey(key) };
    },

    async get({ storageUri }) {
      const target = joinRoot(rootDir, keyFromUri(storageUri));
      try {
        const file = await open(target, "r");
        try {
          const info = await file.stat();
          const data = Buffer.alloc(info.size);
          await file.read(data, 0, info.size, 0);
          return {
            response: new Response(data, {
              headers: {
                "content-type": contentTypeOf(target),
                "content-length": String(info.size),
              },
            }),
          };
        } finally {
          await file.close();
        }
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return { response: null };
        throw err;
      }
    },

    async getDownloadUrl({ storageUri }) {
      return { url: `${normalizedBase}/${keyFromUri(storageUri)}` };
    },

    async exists({ storageUri }) {
      const target = joinRoot(rootDir, keyFromUri(storageUri));
      try {
        await stat(target);
        return { exists: true };
      } catch {
        return { exists: false };
      }
    },

    async delete({ storageUri }) {
      const target = joinRoot(rootDir, keyFromUri(storageUri));
      await rm(target, { force: true });
      return { deleted: true as const };
    },
  } satisfies StorageAdapter;
}
