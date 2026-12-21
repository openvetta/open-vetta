import type { AgentBlueprint, AgentProfile } from "@/shared/agent-profiles";
import { agentAvatarUrl } from "@shared/agent-teams/agent-avatar";
import { AgentAvatarView } from "@vetta-org/theme-ui/chat";
import { useTranslation } from "react-i18next";
import { agentUnavailableReason, type BlueprintDisplayPlugin } from "../lib/blueprint-display";

export interface AgentCardProps {
	readonly agent: AgentProfile;
	readonly blueprint?: AgentBlueprint;
	/** 用于说清楚「档案为什么不可用」。 */
	readonly plugins?: readonly BlueprintDisplayPlugin[];
	readonly onActivate: () => void;
}

/** 智能体库里的一张卡片，点开即查看或编辑档案。 */
export function AgentCard({ agent, blueprint, plugins, onActivate }: AgentCardProps): JSX.Element {
	const { t, i18n } = useTranslation("agent-teams");
	const unavailable = agentUnavailableReason(agent, blueprint, plugins, i18n.language);

	return (
		<div
			className={[
				"group relative rounded-xl border border-border/50 bg-card/40 transition-colors duration-200 hover:border-primary/40 hover:bg-card/60",
				// 插件被禁用时档案灰着留在原地：不隐藏，重新启用就恢复。
				unavailable ? "opacity-60" : "",
			].join(" ")}
		>
			<button
				type="button"
				onClick={onActivate}
				aria-label={agent.name}
				className="flex w-full cursor-pointer items-start gap-3.5 p-4 text-left outline-none"
			>
				<AgentAvatarView name={agent.name} avatar={agentAvatarUrl(agent, blueprint)} size="hero" />

				<span className="flex min-w-0 flex-1 flex-col">
					<span className="truncate text-[14px] font-semibold tracking-tight text-foreground">{agent.name}</span>
					<span className="mt-1.5 line-clamp-2 min-h-9 text-[12px] leading-relaxed text-muted-foreground/80">
						{agent.description}
					</span>
					{unavailable && (
						<span className="mt-1.5 inline-flex w-fit items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
							<span className="icon-[solar--plug-circle-linear] h-3 w-3" aria-hidden="true" />
							{t("library.pluginDisabled", { plugin: unavailable.pluginName })}
						</span>
					)}
				</span>
			</button>
		</div>
	);
}
