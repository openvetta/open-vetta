import { readFileSync } from "node:fs";
import { builtinModules, createRequire } from "node:module";
import { resolve } from "node:path";
import { defineConfig, loadEnv, type Plugin, transformWithEsbuild } from "vite";
import { resolveMainBundleExternals } from "./scripts/packaged-native-dependencies.mjs";
import {
	resolveSpeechInputBuildConfig,
	SPEECH_INPUT_ENABLED_ENV,
} from "./scripts/speech-input-build-config.js";

function toolkitSourceAlias(): Plugin {
	return {
		name: "toolkit-source-alias",
		resolveId(source) {
			if (source === "@vetta/toolkit") {
				return resolve(process.cwd(), "../../packages/toolkit/src/index.ts");
			}
			if (source.startsWith("@vetta/toolkit/")) {
				return resolve(process.cwd(), `../../packages/toolkit/src/${source.slice("@vetta/toolkit/".length)}.ts`);
			}
			return null;
		},
	};
}

/**
 * codemode 沙箱读取的 QuickJS wasm。pi-codemode 默认从自己的包目录解析它，
 * 主进程 bundle 里没有那个目录，所以随构建输出到 dist/main，由 agent-runtime/codemode-assets.ts 传给 coding-agent。
 */
function codemodeWasmAsset(): Plugin {
	return {
		name: "codemode-wasm-asset",
		generateBundle() {
			const wasmPath = createRequire(resolve(process.cwd(), "package.json")).resolve("quickjs-wasi/quickjs.wasm");
			this.emitFile({ type: "asset", fileName: "quickjs.wasm", source: readFileSync(wasmPath) });
		},
	};
}

/**
 * Mermaid 渲染脚本（~5.3 MiB）作为独立静态资产输出到 dist/main，渲染时按需 readFile 读取，
 * 用完即可被 GC 回收；避免 `?raw` 静态/动态 ESM import 把 5.3 MiB 字符串永久锁在模块缓存里。
 */
function mermaidScriptAsset(): Plugin {
	return {
		name: "mermaid-script-asset",
		generateBundle() {
			const scriptPath = createRequire(resolve(process.cwd(), "package.json")).resolve("mermaid/dist/mermaid.min.js");
			this.emitFile({ type: "asset", fileName: "mermaid.min.js", source: readFileSync(scriptPath) });
		},
	};
}

/**
 * Vite 在 library ES 模式下会刻意关闭 esbuild 的 whitespace/comments 压缩（为下游 bundler 保留
 * pure 注释），但 Electron 主进程是最终运行产物。在 renderChunk 阶段做一次标准 esbuild 压缩，
 * 既保持 library 模式的纯 Node ESM 输出（不注入浏览器 __vitePreload），又把主进程体积压到最小。
 */
function minifyMainChunks(sourcemap: boolean): Plugin {
	return {
		name: "minify-main-chunks",
		enforce: "post",
		async generateBundle(_options, bundle) {
			await Promise.all(
				Object.values(bundle).map(async (item) => {
					if (item.type !== "chunk" || !item.fileName.endsWith(".js")) return;
					const result = await transformWithEsbuild(item.code, item.fileName, {
						loader: "js",
						minify: true,
						legalComments: "none",
						sourcemap,
					});
					item.code = result.code;
					if (sourcemap && result.map) {
						item.map = result.map;
					}
				}),
			);
		},
	};
}

export default defineConfig(({ mode }) => {
	// 允许通过 VETTA_BUILD_ENV 覆盖构建模式，方便 dist:*:test 等组合脚本从外层注入，
	// 而不必给每个平台/格式的脚本都复刻一遍。
	// 默认值：vite build 命令的 mode（不指定时为 production）。
	const effectiveMode = process.env.VETTA_BUILD_ENV || mode;
	const env = loadEnv(effectiveMode, process.cwd(), "VETTA_");
	for (const [key, value] of Object.entries(process.env)) {
		if (key.startsWith("VETTA_") && value !== undefined) env[key] = value;
	}
	const speechInputBuildConfig = resolveSpeechInputBuildConfig({ env });
	const developmentWorkspacePackages =
		effectiveMode === "development"
			? [/^@vetta\/(?:action-rpc|ai|coding-agent|remote-control|runtime-core)(?:\/|$)/]
			: [];
	const sourcemapEnabled = (process.env.VETTA_MAIN_SOURCEMAP ?? env.VETTA_MAIN_SOURCEMAP) === "true";

	console.log(
		`[vite.main.config] mode=${effectiveMode}, speechInput=${speechInputBuildConfig.enabled}`,
	);

	// 将 .env.<mode> 中的 VETTA_* 变量内联到构建产物
	const define: Record<string, string> = {};
	for (const [key, value] of Object.entries(env)) {
		define[`process.env.${key}`] = JSON.stringify(value);
	}
	define[`process.env.${SPEECH_INPUT_ENABLED_ENV}`] = JSON.stringify(String(speechInputBuildConfig.enabled));
	// 固化发行配置，防止打包后意外继承启动环境；空仓库由运行时解析为 Vetta 官方源。
	define["process.env.VETTA_OPEN_MARKETPLACE_REPOSITORY"] = JSON.stringify(
		env.VETTA_OPEN_MARKETPLACE_REPOSITORY?.trim() || "",
	);
	// 未配置 ref 时保留“缺省”语义：官方仓库由运行时选择 gh-pages，发行方 fork 仍回退 main。
	define["process.env.VETTA_OPEN_MARKETPLACE_REF"] = env.VETTA_OPEN_MARKETPLACE_REF?.trim()
		? JSON.stringify(env.VETTA_OPEN_MARKETPLACE_REF.trim())
		: "undefined";
	define["process.env.VETTA_OPEN_MARKETPLACE_ARCHIVE_URL"] = JSON.stringify(
		env.VETTA_OPEN_MARKETPLACE_ARCHIVE_URL?.trim() || "",
	);

	return {
		define,
		json: {
			namedExports: true,
			stringify: false,
		},
		plugins: [
			toolkitSourceAlias(),
			codemodeWasmAsset(),
			mermaidScriptAsset(),
			...(effectiveMode !== "development" ? [minifyMainChunks(sourcemapEnabled)] : []),
		],
		resolve: {
			alias: [
				{
					find: /^@vetta\/remote-desktop$/,
					replacement: resolve(process.cwd(), "../../packages/remote-desktop/src/index.ts"),
				},
				{ find: "x11", replacement: resolve(process.cwd(), "src/main/shims/x11.ts") },
				// Electron 的 Node 没有 node:sqlite。undici 的惰性探测被 Rollup 提升成
				// chunk 顶层静态 import，真实内置模块缺失会让整个 chunk 加载失败，
				// 连带 EnvHttpProxyAgent 装不上（详见 shims/node-sqlite.ts）。
				{ find: "node:sqlite", replacement: resolve(process.cwd(), "src/main/shims/node-sqlite.ts") },
			],
		},
		build: {
			lib: {
				entry: {
					index: resolve(process.cwd(), "src/main/main.ts"),
					// uiohook 宿主 worker 线程独立入口：与 index.js 同目录输出，
					// 运行时由 uiohook-gestures.ts 按同目录路径拼接后交给 new Worker()。
					"uiohook-worker": resolve(process.cwd(), "src/main/uiohook-worker.ts"),
					"session-search-worker": resolve(process.cwd(), "src/main/session-search-worker.ts"),
					"storage-scan-worker": resolve(process.cwd(), "src/main/storage-scan-worker.ts"),
					"png-encode-worker": resolve(process.cwd(), "src/main/png-encode-worker.ts"),
					"codemode-worker": resolve(process.cwd(), "src/main/codemode-worker.ts"),
					...(speechInputBuildConfig.enabled
						? { "speech-input-host": resolve(process.cwd(), "src/main/speech-input-host.ts") }
						: {}),
				},
				formats: ["es"],
				fileName: (_format, entryName) => `${entryName}.js`,
			},
			outDir: resolve(process.cwd(), "dist/main"),
			emptyOutDir: true,
			rollupOptions: {
				external: [
					"electron",
					// node:sqlite 走上面的 shim，不能标成 external：标了 external 就会
					// 在产物里留下对真实内置模块的静态 import，而 Electron 没有它。
					...builtinModules.filter((m) => m !== "sqlite" && m !== "node:sqlite"),
					...builtinModules.filter((m) => m !== "sqlite" && m !== "node:sqlite").map((m) => `node:${m}`),
					...developmentWorkspacePackages,
					// 运行时依赖（photon-node / electron-updater / uiohook-napi / ws / koffi 等）
					// 的清单在 scripts/packaged-native-dependencies.mjs：那里同时驱动
					// prepare-pack 的 staging，两边不会再各写一份而漏掉其中之一。
					...resolveMainBundleExternals({ speechInputEnabled: speechInputBuildConfig.enabled }),
				],
			},
			minify: false,
			sourcemap: sourcemapEnabled,
		},
	};
});
