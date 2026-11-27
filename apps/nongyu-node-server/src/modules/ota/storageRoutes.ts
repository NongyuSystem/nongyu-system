import { readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import { Router } from "express";
import multer from "multer";
import { getEnv } from "../../config/env.js";
import { createLocalStorageAdapter } from "./storage.js";

/**
 * 存储 HTTP 路由（hot-updater CLI 的 `standaloneStorage` 协议）。
 *
 * `@hot-updater/server` 只提供数据库 handlers，**不含**存储路由；
 * 官方是靠 `hot-updater infra` 脚手架生成完整 server 才有的。
 * 我们按 CLI 期望的路径补 6 个薄封装，全部走同一个本地磁盘适配器。
 *
 * 路径（挂在 /api/admin/ota/raw 之下，由 requireAdminAuth 保护）：
 *   POST /upload    body { key, body(base64), contentType, contentLength } → { storageUri }
 *   POST /get       body { storageUri } → 文件二进制
 *   POST /exists    body { storageUri } → { exists }
 *   DELETE /delete  body { storageUri } → { deleted: true }
 *   POST /list      body { prefix? } → StorageObject[]
 *   POST /delete-objects body { keys: string[] } → { deleted: number }
 */
function tryParseJson(buf: Buffer): Record<string, unknown> | null {
  if (buf.byteLength === 0) return null;
  try {
    const parsed: unknown = JSON.parse(buf.toString("utf8"));
    return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export function createOtaStorageRouter(): Router {
  const env = getEnv();
  const storage = createLocalStorageAdapter({
    rootDir: env.OTA_STORAGE_DIR,
    publicBaseUrl: env.OTA_PUBLIC_BASE_URL,
  });
  const rootDir = path.resolve(env.OTA_STORAGE_DIR);
  const router = Router();
  // CLI 的存储客户端用 multipart/form-data（字段 file + key），内存接收后落盘
  const uploadMiddleware = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 200 * 1024 * 1024 },
  });

  router.post("/upload", uploadMiddleware.single("file"), async (req, res, next) => {
    try {
      // 该路由由 multer 接收 multipart（字段 file），文件内容为 Buffer，兼容两种载荷：
      // 1) CLI 的 JSON：{ key, body: base64, contentType, contentLength }
      // 2) 原始二进制 + ?key= 或 x-ota-key 头
      const fileBuffer = (req as { file?: { buffer?: Buffer } }).file?.buffer;
      let raw: Buffer = fileBuffer && fileBuffer.byteLength > 0 ? fileBuffer : Buffer.alloc(0);

      let key = typeof req.query.key === "string" ? req.query.key : "";
      const headerKey = req.header("x-ota-key");
      if (!key && headerKey) key = headerKey;

      let buffer: Buffer = raw;
      let contentType = req.header("x-ota-content-type") ?? "application/octet-stream";
      let contentLength: number | undefined = raw.byteLength;

      const multipartKey = (req.body as { key?: unknown } | undefined)?.key;
      if (typeof multipartKey === "string" && multipartKey.length > 0) key = multipartKey;

      const asJson = raw.byteLength > 0 ? tryParseJson(raw) : null;
      if (asJson) {
        if (typeof asJson.key === "string") key = asJson.key;
        if (typeof asJson.body === "string") buffer = Buffer.from(asJson.body, "base64");
        if (typeof asJson.contentType === "string") contentType = asJson.contentType;
        if (typeof asJson.contentLength === "number") contentLength = asJson.contentLength;
      }

      if (!key || buffer.byteLength === 0) {
        res.status(400).json({
          code: 40001,
          message: "upload 需要 key（?key= 或 JSON.key）以及非空内容",
          data: null,
        });
        return;
      }
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array(buffer));
          controller.close();
        },
      });
      const result = await storage.put!({
        key,
        body: stream,
        contentType: contentType ?? "application/octet-stream",
        contentLength: contentLength ?? buffer.byteLength,
      });
      res.json(result);
    } catch (err) {
      next(err);
    }
  });

  router.post("/get", async (req, res, next) => {
    try {
      const { storageUri } = (req.body ?? {}) as { storageUri?: string };
      if (!storageUri) {
        res.status(400).json({ code: 40001, message: "storageUri 必填", data: null });
        return;
      }
      const got = await storage.get!({ storageUri });
      if (!got.response) {
        res.status(404).json({ code: 40402, message: "对象不存在", data: null });
        return;
      }
      const arrayBuffer = await got.response.arrayBuffer();
      res.setHeader(
        "content-type",
        got.response.headers.get("content-type") ?? "application/octet-stream",
      );
      res.setHeader("content-length", String(arrayBuffer.byteLength));
      res.send(Buffer.from(arrayBuffer));
    } catch (err) {
      next(err);
    }
  });

  router.post("/exists", async (req, res, next) => {
    try {
      const { storageUri } = (req.body ?? {}) as { storageUri?: string };
      if (!storageUri) {
        res.status(400).json({ code: 40001, message: "storageUri 必填", data: null });
        return;
      }
      res.json(await storage.exists!({ storageUri }));
    } catch (err) {
      next(err);
    }
  });

  router.delete("/delete", async (req, res, next) => {
    try {
      const { storageUri } = (req.body ?? {}) as { storageUri?: string };
      if (!storageUri) {
        res.status(400).json({ code: 40001, message: "storageUri 必填", data: null });
        return;
      }
      res.json(await storage.delete!({ storageUri }));
    } catch (err) {
      next(err);
    }
  });

  router.post("/list", async (req, res, next) => {
    try {
      const { prefix } = (req.body ?? {}) as { prefix?: string };
      const base = path.resolve(rootDir, prefix ?? "");
      const objects: { key: string; storageUri: string; size: number; lastModifiedAt: Date }[] = [];

      async function walk(dir: string): Promise<void> {
        let entries;
        try {
          entries = await readdir(dir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const entry of entries) {
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(full);
            continue;
          }
          const info = await stat(full);
          const key = path.relative(rootDir, full).split(path.sep).join("/");
          objects.push({
            key,
            storageUri: `nongyu-ota://default/${key}`,
            size: info.size,
            lastModifiedAt: info.mtime,
          });
        }
      }

      await walk(base);
      // CLI 的 storage prune 期望分页形状 { objects, ... }，不是裸数组
      res.json({ objects, nextCursor: null });
    } catch (err) {
      next(err);
    }
  });

  router.post("/delete-objects", async (req, res, next) => {
    try {
      const { keys } = (req.body ?? {}) as { keys?: string[] };
      if (!Array.isArray(keys)) {
        res.status(400).json({ code: 40001, message: "keys 必须是数组", data: null });
        return;
      }
      await Promise.all(
        keys.map((key) => {
          const target = path.resolve(rootDir, key);
          if (!target.startsWith(rootDir + path.sep)) return Promise.resolve();
          return rm(target, { force: true }).catch(() => undefined);
        }),
      );
      res.json({ deleted: keys.length });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
