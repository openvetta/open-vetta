import type { AgentProfile } from "@/shared/agent-profiles";
import { useAgentAvatarResolver } from "@shared/agent-teams/agent-avatar";
import { loadAgentProfiles } from "@shared/agent-teams/agent-profile-directory";
import { useLocalizedAgentProfiles } from "@shared/agent-teams/agent-profile-localization";
import { BotAvatar } from "@shared/components/BotAvatar";
import { cn } from "@shared/lib/utils";
import { StagePickerListView, type StagePickerOptionView } from "@vetta-org/theme-ui/chat/StagePickerListView";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { AvatarStackView } from "@vetta-org/theme-ui/shared/AvatarStackView";
import { Dialog as DialogPrimitive } from "radix-ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { agentTargetKey, filterTargetOptions, type NewSessionTargetKey, type NewSessionTargetOption } from "./target";

export interface NewSessionAgentSelectorProps {
	readonly selectedKey: NewSessionTargetKey | null;
	readonly onSelect: (targetKey: NewSessionTargetKey | null) => void;
	readonly className?: string;
}

const SEARCH_THRESHOLD = 5;

/**
 * 「切换智能体」入口：未选时是 BotAvatar + 文案的 chip，选中后原地变成该智能体的头像 + 名字，
 * 再次点击可换。点开是舞台浮层而不是下拉，智能体单列竖排，条目多时可搜索。
 */
export function NewSessionAgentSelector({
	selectedKey,
	onSelect,
	className,
}: NewSessionAgentSelectorProps): JSX.Element {
	const { t } = useTranslation("chat");
	const [loadedProfiles, setProfiles] = useState<readonly AgentProfile[]>();
	const profiles = useLocalizedAgentProfiles(loadedProfiles);
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState<string | null>(null);

	const load = useCallback(async () => {
		setLoading(true);
		setError(null);
		try {
			setProfiles(await loadAgentProfiles());
		} catch (cause) {
			setError(cause instanceof Error ? cause.message : String(cause));
		} finally {
			setLoading(false);
		}
	}, []);

	useEffect(() => {
		void load();
	}, [load]);
	const resolveAvatar = useAgentAvatarResolver();
	const agentOptions = useMemo<readonly NewSessionTargetOption[]>(
		() =>
			(profiles ?? []).map((agent) => ({
				targetKey: agentTargetKey(agent.id),
				title: agent.name,
				...(agent.description ? { subtitle: agent.description } : {}),
				avatarUrls: [resolveAvatar(agent)],
				selected: selectedKey === agentTargetKey(agent.id),
			})),
		[profiles, resolveAvatar, selectedKey],
	);
	const visibleAgents = useMemo(() => filterTargetOptions(agentOptions, query), [agentOptions, query]);
	const selectedOption = agentOptions.find((option) => option.targetKey === selectedKey);
	const searchVisible = agentOptions.length > SEARCH_THRESHOLD;

	const handleOpenChange = useCallback((next: boolean) => {
		setOpen(next);
		if (!next) setQuery("");
	}, []);
	const handleSelect = useCallback(
		(next: string | null) => {
			onSelect(next as NewSessionTargetKey | null);
			handleOpenChange(false);
		},
		[handleOpenChange, onSelect],
	);

	const triggerLabel = selectedOption
		? t("newSession.agentSelector.switchTitle")
		: t("newSession.agentSelector.pickTitle");

	return (
		<DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
			{/* 触发器外的 flex-1 容器吃掉选项行里项目选择器剩下的全部宽度；触发器自身仍按内容宽，
			    名字变长时能持续舒展，只有真的超出剩余宽度才省略。 */}
			<div className="flex min-w-32 flex-1 items-center">
				{/* BotAvatar 自身是 <button>，套在 button 触发器里会被 HTML 解析器提前闭合，
				    因此这里用 asChild + div 手写键盘行为。 */}
				<DialogPrimitive.Trigger asChild>
					<div
						role="button"
						tabIndex={0}
						aria-label={triggerLabel}
						title={selectedOption?.title ?? triggerLabel}
						className={cn(
							"no-drag flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground dark:bg-card dark:data-[state=open]:bg-accent",
							className,
						)}
						onKeyDown={(event) => {
							if (event.key !== "Enter" && event.key !== " ") return;
							event.preventDefault();
							handleOpenChange(true);
						}}
					>
						{selectedOption?.avatarUrls?.length ? (
							<AvatarStackView avatarUrls={selectedOption.avatarUrls} />
						) : (
							<BotAvatar size="sm" className="pointer-events-none -ml-1" />
						)}
						<span className="min-w-0 truncate">{selectedOption?.title ?? t("newSession.agentSelector.pick")}</span>
						<span className="icon-[solar--arrow-right-up-linear] h-3 w-3 shrink-0 opacity-70" aria-hidden />
					</div>
				</DialogPrimitive.Trigger>
			</div>
			<StageDialogContent
				closeLabel={t("newSession.agentSelector.close")}
				onOpenAutoFocus={(event) => {
					// 有搜索框时让它接住焦点，方便直接打字；没有时不要把焦点环落在第一张卡片上。
					if (!searchVisible) event.preventDefault();
				}}
				artwork={
					<>
						<DialogPrimitive.Title className="sr-only">{t("newSession.agentSelector.pick")}</DialogPrimitive.Title>
						<DialogPrimitive.Description className="sr-only">{triggerLabel}</DialogPrimitive.Description>
						<StagePickerListView
							status={loading ? "loading" : error ? "error" : "ready"}
							sections={[
								{ label: t("newSession.agentSelector.groupAgents"), options: visibleAgents.map(toStageOption) },
							]}
							labels={{
								searchPlaceholder: t("newSession.agentSelector.searchPlaceholder"),
								clear: t("newSession.agentSelector.clear"),
								empty: t("newSession.agentSelector.empty"),
								loading: t("newSession.agentSelector.loading"),
								error: t("newSession.agentSelector.error"),
								retry: t("newSession.agentSelector.retry"),
							}}
							searchVisible={searchVisible}
							query={query}
							clearVisible={selectedKey !== null}
							onQueryChange={setQuery}
							onSelect={handleSelect}
							onRetry={() => void load()}
						/>
					</>
				}
			/>
		</DialogPrimitive.Root>
	);
}

function toStageOption(option: NewSessionTargetOption): StagePickerOptionView {
	return {
		key: option.targetKey,
		title: option.title,
		selected: option.selected,
		...(option.subtitle ? { subtitle: option.subtitle } : {}),
		...(option.avatarUrls ? { avatarUrls: option.avatarUrls } : {}),
	};
}
