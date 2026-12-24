import type { InstalledPlugin } from "@preload/api";
import { pluginHandlerGenerationKey } from "./plugin-handler-generation-key";
import { getPluginHostBridgeRuntimeState } from "./plugin-host-bridge-runtime-state";
import { logPluginRuntimeError } from "./plugin-runtime-log";

/** What a capability session was allowed to do when it was opened. */
export interface PluginSessionAuthority {
	readonly grantedPermissions: readonly string[];
	readonly trustLevel: InstalledPlugin["trustLevel"];
}

export interface PluginSessionSuccessor {
	readonly id: string;
	readonly authority: PluginSessionAuthority;
}

interface RetainedSession {
	readonly pluginId: string;
	readonly authority: PluginSessionAuthority;
	close(): Promise<void>;
}

const retainedSessions = new Set<RetainedSession>();

/**
 * 普通重载后，旧 activation 的 handler 会被活动 Turn 继续租用（ADR-0069）；它们调用宿主能力用的
 * 正是旧 session，所以 session 要活到最后一个 handler 被释放，而不是随重载立即关闭。
 *
 * 返回 false 表示没有保留，调用方应立即关闭：没有接替者、接替者权限更少，或旧 handler 已全部释放。
 */
export function retainSupersededSession(options: {
	pluginId: string;
	activationId: string;
	authority: PluginSessionAuthority;
	successor: PluginSessionSuccessor | undefined;
	closeSession: () => Promise<void>;
}): boolean {
	const { pluginId, activationId, authority, successor, closeSession } = options;
	if (!isCoveredBy(pluginId, authority, successor)) return false;
	const heldHandlers = collectHeldHandlers(activationId);
	if (heldHandlers.size === 0) return false;

	const session: RetainedSession = {
		pluginId,
		authority,
		close: async () => {
			if (!retainedSessions.delete(session)) return;
			unsubscribe();
			try {
				await closeSession();
			} catch (error) {
				logPluginRuntimeError(
					"superseded capability session close failed",
					{ pluginId, activationId, stage: "close-capability-session" },
					error,
				);
			}
		},
	};
	const unsubscribe = window.vetta.plugins.onAgentHandlerReleased((event) => {
		heldHandlers.delete(
			heldHandlerKey(event.kind, pluginHandlerGenerationKey(event.pluginId, event.handlerId, event.activationId)),
		);
		if (heldHandlers.size === 0) void session.close();
	});
	retainedSessions.add(session);
	return true;
}

/** 停用、卸载、撤权或宿主卸载是安全边界：不等 Turn 结束，立即关闭不再被当前插件覆盖的旧 session。 */
export async function closeUncoveredSupersededSessions(
	currentPlugins: readonly PluginSessionSuccessor[],
): Promise<void> {
	const currentById = new Map(currentPlugins.map((plugin) => [plugin.id, plugin]));
	await Promise.all(
		[...retainedSessions]
			.filter(({ pluginId, authority }) => !isCoveredBy(pluginId, authority, currentById.get(pluginId)))
			.map((session) => session.close()),
	);
}

function isCoveredBy(
	pluginId: string,
	authority: PluginSessionAuthority,
	successor: PluginSessionSuccessor | undefined,
): boolean {
	if (successor?.id !== pluginId || successor.authority.trustLevel !== authority.trustLevel) return false;
	const granted = new Set(successor.authority.grantedPermissions);
	return authority.grantedPermissions.every((permission) => granted.has(permission));
}

function collectHeldHandlers(activationId: string): Set<string> {
	const state = getPluginHostBridgeRuntimeState();
	const held = new Set<string>();
	for (const [kind, handlers] of [
		["tool", state.agentToolHandlers],
		["hook", state.agentHookHandlers],
		["continuation", state.continuationHandlers],
		["system-prompt", state.systemPromptHandlers],
	] as const) {
		for (const [key, entry] of handlers) {
			if (entry.activationId === activationId) held.add(heldHandlerKey(kind, key));
		}
	}
	return held;
}

function heldHandlerKey(kind: string, generationKey: string): string {
	return `${kind}\u0000${generationKey}`;
}
