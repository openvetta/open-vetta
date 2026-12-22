import { cn } from "@shared/lib/utils";
import { SkillTypeIcon } from "@vetta-org/theme-ui/skills/skill-icon";
import {
	DropdownMenu,
	DropdownMenuCheckboxItem,
	DropdownMenuContent,
	DropdownMenuLabel,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@vetta-org/ui/dropdown-menu";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SWARM_UNAVAILABLE_REASON_KEYS, useSwarmAvailability } from "../../hooks/useSwarmAvailability";
import type { NewSessionSwarmModel } from "./useNewSessionSwarm";

/**
 * 「团队协作」：这次会话用哪个蜂巢，或者不用。两样都没选时由模型按任务判断；
 * 再点一次已选中的那项就回到这个状态。
 */
export function NewSessionSwarmSelector({
	options,
	selected,
	off,
	onSelect,
	onOffChange,
}: NewSessionSwarmModel): JSX.Element {
	const { t } = useTranslation("chat");
	const [open, setOpen] = useState(false);
	const unavailable = useSwarmAvailability(undefined, open);
	const label = selected?.label ?? t(off ? "newSession.swarmSelector.off" : "newSession.swarmSelector.trigger");

	return (
		<DropdownMenu open={open} onOpenChange={setOpen}>
			<DropdownMenuTrigger asChild>
				<button
					type="button"
					aria-label={t("newSession.swarmSelector.triggerTitle")}
					title={t("newSession.swarmSelector.triggerTitle")}
					className={cn(
						"no-drag flex h-7 min-w-0 max-w-[12rem] items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12px] font-medium transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground dark:bg-card dark:hover:bg-accent dark:data-[state=open]:bg-accent",
						selected || off ? "text-foreground" : "text-muted-foreground",
					)}
				>
					{selected ? (
						<SkillTypeIcon icon={selected.icon} className="h-3.5 w-3.5 shrink-0" />
					) : (
						<span className="icon-[solar--users-group-rounded-linear] h-3.5 w-3.5 shrink-0" aria-hidden />
					)}
					<span className="min-w-0 truncate">{label}</span>
					<span className="icon-[solar--alt-arrow-down-linear] h-3 w-3 shrink-0 opacity-60" aria-hidden />
				</button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="start" side="bottom" className="w-72">
				<DropdownMenuLabel className="font-normal">
					{unavailable ? t(SWARM_UNAVAILABLE_REASON_KEYS[unavailable]) : t("newSession.swarmSelector.hint")}
				</DropdownMenuLabel>
				{options.map((option) => (
					<DropdownMenuCheckboxItem
						key={option.name}
						checked={selected?.name === option.name}
						disabled={unavailable !== null}
						onCheckedChange={(checked) => onSelect(checked ? option.name : null)}
					>
						<SkillTypeIcon icon={option.icon} className="h-4 w-4 shrink-0" />
						<OptionText title={option.label} description={option.description} />
					</DropdownMenuCheckboxItem>
				))}
				{options.length > 0 ? <DropdownMenuSeparator /> : null}
				<DropdownMenuCheckboxItem
					checked={off}
					disabled={unavailable !== null}
					onCheckedChange={(checked) => onOffChange(checked)}
				>
					<span className="icon-[solar--user-rounded-linear] h-4 w-4 shrink-0 opacity-75" aria-hidden />
					<OptionText
						title={t("newSession.swarmSelector.off")}
						description={t("newSession.swarmSelector.offDescription")}
					/>
				</DropdownMenuCheckboxItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

function OptionText({ title, description }: { readonly title: string; readonly description: string }): JSX.Element {
	return (
		<span className="flex min-w-0 flex-1 flex-col py-0.5">
			<span className="truncate">{title}</span>
			<span className="truncate text-[11px] text-muted-foreground">{description}</span>
		</span>
	);
}
