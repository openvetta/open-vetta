import { SwarmSkillStage, type SwarmSkillStageTarget } from "@domains/abilities/components/swarm/SwarmSkillStage";
import { cn } from "@shared/lib/utils";
import { StagePickerListView, type StagePickerOptionView } from "@vetta-org/theme-ui/chat/StagePickerListView";
import { StageDialogContent } from "@vetta-org/theme-ui/shared";
import { PixelBee } from "@vetta-org/theme-ui/swarm";
import { Button } from "@vetta-org/ui/button";
import { Dialog } from "radix-ui";
import { type KeyboardEvent, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { SWARM_UNAVAILABLE_REASON_KEYS, useSwarmAvailability } from "../../hooks/useSwarmAvailability";
import { focusInputEditor } from "../input-bar/editor/inputEditorHandle";
import { moveHighlight } from "./project-selector/project-selection";
import { matchesSwarmQuery } from "./swarm-choice";
import type { NewSessionSwarmModel } from "./useNewSessionSwarm";

/** Skill names are never empty, so an empty key cannot collide with one. */
const OFF_KEY = "";
const BEE_SIZE = 36;
const NEW_SWARM: SwarmSkillStageTarget = { kind: "create", draft: { name: "", description: "", color: 0, body: "" } };

/**
 * 「团队协作」：这次会话用哪个蜂巢，或者不用。点开是舞台浮层，搜索、键盘与右栏的新建都与旁边的项目选择器同一套
 * （搜索框常驻，不看条数）；两样都没选时由模型按任务判断，选过之后列表顶部有一条可以回到这个状态。
 */
export function NewSessionSwarmSelector({
	options,
	selected,
	off,
	onSelect,
	onOffChange,
	creating,
	onCreatingChange,
}: NewSessionSwarmModel): JSX.Element {
	const { t } = useTranslation("chat");
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const [highlightIndex, setHighlightIndex] = useState(-1);
	const chosen = useRef(false);
	const unavailable = useSwarmAvailability(undefined, open);
	const label = selected?.label ?? t(off ? "newSession.swarmSelector.off" : "newSession.swarmSelector.trigger");

	const offRow = {
		name: OFF_KEY,
		label: t("newSession.swarmSelector.off"),
		description: t("newSession.swarmSelector.offDescription"),
		bee: null,
	};
	// 平时排第一；搜索时让位给搜到的蜂巢，免得按 ↓ 回车误选成「不使用」。
	const rows: readonly StagePickerOptionView[] = (query.trim() ? [...options, offRow] : [offRow, ...options])
		.filter((option) => matchesSwarmQuery(option, query))
		.map((option, index) => ({
			key: option.name,
			title: option.label,
			subtitle: option.description,
			...(option.bee
				? { leading: <PixelBee kind={option.bee.kind} color={option.bee.color} size={BEE_SIZE} /> }
				: { icon: "icon-[solar--user-rounded-linear]" }),
			selected: option.name === OFF_KEY ? off : selected?.name === option.name,
			highlighted: index === highlightIndex,
			disabled: unavailable !== null,
		}));

	function handleOpenChange(next: boolean): void {
		setOpen(next);
		if (!next) {
			setQuery("");
			setHighlightIndex(-1);
		}
	}

	function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
		// 输入法选词时的回车和方向键归输入法。
		if (event.nativeEvent.isComposing) return;
		if (event.key === "ArrowDown" || event.key === "ArrowUp") {
			event.preventDefault();
			const delta = event.key === "ArrowDown" ? 1 : -1;
			setHighlightIndex((current) => moveHighlight(current, delta, rows.length));
		} else if (event.key === "Enter") {
			event.preventDefault();
			const target = rows[highlightIndex] ?? (rows.length === 1 ? rows[0] : undefined);
			if (target && !target.disabled) choose(target.key);
		}
	}

	function choose(key: string | null): void {
		if (key === OFF_KEY) {
			onOffChange(true);
		} else {
			onSelect(key);
		}
		chosen.current = true;
		handleOpenChange(false);
	}

	return (
		<>
			<Dialog.Root open={open} onOpenChange={handleOpenChange}>
				<Dialog.Trigger asChild>
					<button
						type="button"
						aria-label={t("newSession.swarmSelector.triggerTitle")}
						title={t("newSession.swarmSelector.triggerTitle")}
						className={cn(
							"no-drag flex h-7 min-w-0 max-w-[12rem] items-center gap-1.5 rounded-lg bg-muted px-2.5 text-[12px] font-medium transition-colors hover:bg-accent hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground dark:bg-card dark:hover:bg-accent dark:data-[state=open]:bg-accent",
							selected || off ? "text-foreground" : "text-muted-foreground/80",
						)}
					>
						{selected?.icon ? (
							<img src={selected.icon} alt="" className="h-4 w-4 shrink-0 object-contain" />
						) : (
							<span className="icon-[solar--users-group-rounded-linear] h-3.5 w-3.5 shrink-0" aria-hidden />
						)}
						<span className="min-w-0 truncate">{label}</span>
						<span className="icon-[solar--arrow-right-up-linear] h-3 w-3 shrink-0 opacity-70" aria-hidden />
					</button>
				</Dialog.Trigger>
				<StageDialogContent
					closeLabel={t("newSession.swarmSelector.close")}
					onCloseAutoFocus={(event) => {
						// 选完直接接着打字；只是关掉时焦点照常回到按钮。
						if (!chosen.current) return;
						chosen.current = false;
						event.preventDefault();
						focusInputEditor();
					}}
					artwork={
						<StagePickerListView
							sections={[{ listLabel: t("newSession.swarmSelector.trigger"), options: rows }]}
							labels={{
								searchPlaceholder: t("newSession.swarmSelector.searchPlaceholder"),
								clear: t("newSession.swarmSelector.clear"),
								empty: t("newSession.swarmSelector.empty"),
							}}
							searchVisible
							query={query}
							clearVisible={selected !== null || off}
							onQueryChange={(next) => {
								setQuery(next);
								setHighlightIndex(-1);
							}}
							onSearchKeyDown={handleSearchKeyDown}
							onSelect={choose}
						/>
					}
				>
					<Dialog.Title className="text-[20px] font-semibold text-foreground">
						{t("newSession.swarmSelector.trigger")}
					</Dialog.Title>
					<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
						{t("newSession.swarmSelector.description")}
					</Dialog.Description>
					<Button
						variant="primary"
						className="mt-7 w-full"
						onClick={() => {
							handleOpenChange(false);
							onCreatingChange(true);
						}}
					>
						<span className="icon-[solar--add-circle-linear] h-4 w-4" aria-hidden />
						{t("newSession.swarmSelector.create")}
					</Button>
					{unavailable ? (
						<p className="mt-4 text-[13px] leading-relaxed text-foreground">
							{t(SWARM_UNAVAILABLE_REASON_KEYS[unavailable])}
						</p>
					) : null}
				</StageDialogContent>
			</Dialog.Root>
			{creating ? (
				<SwarmSkillStage
					target={NEW_SWARM}
					onCopy={() => undefined}
					onDelete={() => undefined}
					// 回到列表：刚建好的那个可以接着选。
					onClose={() => {
						onCreatingChange(false);
						handleOpenChange(true);
					}}
				/>
			) : null}
		</>
	);
}
