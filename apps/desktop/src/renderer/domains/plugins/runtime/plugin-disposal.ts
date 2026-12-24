import type { LoadedPlugin } from "./plugin-local-contributions";
import { logPluginRuntimeError } from "./plugin-runtime-log";
import { closeUncoveredSupersededSessions } from "./superseded-capability-sessions";

/** `currentPlugins` 是释放之后仍在运行的插件；不在其中的插件视为停用，旧 Turn 也不再保留其能力。 */
export async function disposePlugins(
	plugins: readonly LoadedPlugin[],
	currentPlugins: readonly LoadedPlugin[],
	reason: string,
): Promise<void> {
	const currentById = new Map(currentPlugins.map((plugin) => [plugin.id, plugin]));
	await closeUncoveredSupersededSessions(currentPlugins);
	await Promise.all(
		plugins.map(async (plugin) => {
			try {
				await plugin.dispose(currentById.get(plugin.id));
			} catch (error) {
				logPluginRuntimeError(
					"plugin disposal failed",
					{
						pluginId: plugin.id,
						pluginVersion: plugin.version,
						stage: "dispose",
						reason,
					},
					error,
				);
			}
		}),
	);
}
