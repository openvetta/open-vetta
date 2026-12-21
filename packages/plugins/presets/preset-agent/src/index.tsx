import { definePlugin } from "@vetta-org/plugin-sdk";

/**
 * 纯预设插件：协作技能完全由 plugin.json 的 `agent.skillPaths` 声明，运行时不需要任何贡献。入口只为满足 manifest 的
 * entry/moduleFederation 约定。
 */
export default definePlugin({
	activate() {},
});
