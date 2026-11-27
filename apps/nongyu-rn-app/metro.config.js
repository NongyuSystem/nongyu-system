const path = require("path");
const fs = require("fs");
const { getDefaultConfig } = require("expo/metro-config");

/** @type {import('expo/metro-config').MetroConfig} */
const config = getDefaultConfig(__dirname);

// monorepo：只监听 workspace 包目录，不监听仓库根。
//
// 为什么不再监听整个仓库根：根 `node_modules` 下是 pnpm 的 `.pnpm` 虚拟 store（1700+ 目录，
// 且大量是指向 store 的 junction）。@expo/metro-file-map 的 TreeFS 在 Windows 上遇到
// junction 会抛 `Failed to make parent directory entry`，直接崩掉 dev server。
// 解析 workspace 包并不需要"监听"根目录，靠下方 nodeModulesPaths 即可；监听 packages/ 已足够
// 保证改包内源码时 Metro 能感知。
const workspaceRoot = path.resolve(__dirname, "../..");
config.watchFolders = [path.resolve(workspaceRoot, "packages")];
config.resolver.nodeModulesPaths = [
  path.resolve(__dirname, "node_modules"),
  path.resolve(workspaceRoot, "node_modules"),
];

/** pnpm 虚拟 store 的 hoist 目录：未在 package.json 声明、只经传递依赖可达的包只能从这里找到 */
const hoistedModulesDir = path.resolve(workspaceRoot, "node_modules", ".pnpm", "node_modules");

/**
 * 把只存在于 pnpm hoist 目录下的包解析成 store 里的真实目录（dereference junction，
 * 避免 Metro 在 Windows 下对 junction 解析失败）
 */
function resolveHoistedPackage(name) {
  const pkgJson = require.resolve(`${name}/package.json`, { paths: [hoistedModulesDir] });
  return fs.realpathSync.native(path.dirname(pkgJson));
}

/**
 * nongyu-tool-jiaowu 使用 iconv-lite 解码教务 GBK 响应。
 * iconv-lite 会 require Node 内置 `string_decoder`，Hermes/Metro 默认没有，
 * 需映射到 npm polyfill，否则教务相关页面 bundling 失败（白屏）。
 */
config.resolver.extraNodeModules = {
  ...config.resolver.extraNodeModules,
  string_decoder: path.dirname(require.resolve("string_decoder/package.json")),
  buffer: path.dirname(require.resolve("buffer/package.json")),
  /**
   * markdown-it（react-native-markdown-display 依赖）会 import Node 已废弃的内置 `punycode`，
   * Metro/Hermes 没有该内置模块，必须映射到 npm 上的同实现包，否则 Agent 页面 bundling 失败。
   */
  punycode: resolveHoistedPackage("punycode"),
  // 本地 Expo 模块不进 package.json dependencies（避免与 nativeModulesDir 重复 autolink）
  "nongyu-android-widget": path.resolve(__dirname, "modules/nongyu-android-widget"),
};

/**
 * 排除 `node_modules/.ignored_*`（pnpm/工具链生成的 junction）。
 *
 * 现象：dev server 启动时 @expo/metro-file-map 的 TreeFS 在 Windows 上遇到这些 junction
 * 会抛 `TreeFS: Failed to make parent directory entry for node_modules\.ignored_xxx\...` 并崩溃。
 * 它们只是"重复包"的占位链接，真实包走 `node_modules/<pkg>` 正常解析，因此直接从文件索引里屏蔽。
 */
config.resolver.blockList = [
  ...(Array.isArray(config.resolver.blockList)
    ? config.resolver.blockList
    : config.resolver.blockList
      ? [config.resolver.blockList]
      : []),
  /[\\/]node_modules[\\/]\.ignored_/,
];

module.exports = config;
