import { useLocalizedAgentProfiles } from "@shared/agent-teams/agent-profile-localization";
import { type Dispatch, type SetStateAction, useEffect, useState } from "react";
import type { AgentBlueprint, AgentProfile } from "@/shared/agent-profiles";
import type { BlueprintDisplayPlugin } from "../lib/blueprint-display";
import type { AgentCapabilityOption } from "../lib/capability-options";
import { type AgentProfileResources, loadAgentProfileResources } from "../services/load-agent-profile-resources";

/** 智能体库页要用的档案、蓝图与能力目录，集中加载，由库 model 消费。 */
export interface AgentProfileResourcesState {
	/** 已按界面语言解析插件名称的展示列表；`setProfiles` 的函数式更新拿到的仍是原始列表。 */
	readonly profiles?: readonly AgentProfile[];
	readonly setProfiles: Dispatch<SetStateAction<readonly AgentProfile[] | undefined>>;
	readonly blueprints: readonly AgentBlueprint[];
	readonly capabilities: readonly AgentCapabilityOption[];
	readonly plugins: readonly BlueprintDisplayPlugin[];
	readonly loading: boolean;
	readonly error?: string;
	readonly setError: (error: string | undefined) => void;
}

export function useAgentProfileResources(): AgentProfileResourcesState {
	const [profiles, setProfiles] = useState<readonly AgentProfile[]>();
	const [blueprints, setBlueprints] = useState<readonly AgentBlueprint[]>([]);
	const [plugins, setPlugins] = useState<readonly BlueprintDisplayPlugin[]>([]);
	const [capabilities, setCapabilities] = useState<readonly AgentCapabilityOption[]>([]);
	const [loading, setLoading] = useState(true);
	const [error, setError] = useState<string>();

	useEffect(() => {
		let cancelled = false;
		const apply = (resources: AgentProfileResources): void => {
			if (cancelled) return;
			setProfiles(resources.profiles);
			setBlueprints(resources.blueprints);
			setPlugins(resources.plugins);
			setCapabilities(resources.capabilities);
		};
		void loadAgentProfileResources()
			.then(apply)
			.catch((cause: unknown) => {
				if (!cancelled) setError(agentProfileErrorMessage(cause));
			})
			.finally(() => {
				if (!cancelled) setLoading(false);
			});
		/**
		 * 插件重铺预设后跟着刷新。
		 *
		 * 插件贡献的智能体由提供方维护，装卸插件和开发态热重载都会在用户没动手的情况下改动档案库；
		 * 不听这条事件，列表会一直停在旧阵容直到重启 App。blueprint 一起重取：人设与头像同样随插件走。
		 */
		const unsubscribe = window.vetta.agentProfiles.onChanged(() => {
			void loadAgentProfileResources()
				.then(apply)
				.catch(() => {
					// 后台刷新失败保持现状：用户没有发起任何操作，弹错只会平白打断他。
				});
		});
		return () => {
			cancelled = true;
			unsubscribe();
		};
	}, []);

	return {
		profiles: useLocalizedAgentProfiles(profiles),
		setProfiles,
		blueprints,
		plugins,
		capabilities,
		loading,
		error,
		setError,
	};
}

export function agentProfileErrorMessage(cause: unknown): string {
	return cause instanceof Error ? cause.message : String(cause);
}
