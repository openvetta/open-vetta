import { pageHeaderImmersiveAtom, pageHeaderLeftSlotAtom, pageHeaderRightSlotAtom } from "@shared/store/ui-atoms";
import { useHeaderCrowded } from "@vetta-org/theme-ui/app-shell/header-crowding";
import { SettingsAiAssistButtonView } from "@vetta-org/theme-ui/settings";
import { SegmentedControl } from "@vetta-org/theme-ui/shared";
import { Button, cn } from "@vetta-org/ui";
import { useSetAtom } from "jotai";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import type { AbilitiesModel, AbilityScope } from "../types";
import { AbilityCategoryTabs } from "./AbilityCategoryTabs";

interface AbilitiesHeaderProps {
	model: AbilitiesModel;
	onCreatePlugin: () => void;
	onOpenSources: () => void;
}

/** 能力页的窗口顶栏：左边是分类标签，右边是整页的操作。自己不渲染，只把内容放进顶栏。 */
export function AbilitiesHeader(props: AbilitiesHeaderProps): null {
	const setLeftSlot = useSetAtom(pageHeaderLeftSlotAtom);
	const setRightSlot = useSetAtom(pageHeaderRightSlotAtom);
	const setImmersive = useSetAtom(pageHeaderImmersiveAtom);
	const { categories, category, setCategory } = props.model;

	useEffect(() => {
		setLeftSlot(<AbilityCategoryTabs categories={categories} value={category} onChange={setCategory} />);
	}, [categories, category, setCategory, setLeftSlot]);
	// model 每次渲染都是新对象；这里只重画顶栏，不会带动页面。
	useEffect(() => {
		setRightSlot(<AbilitiesHeaderActions {...props} />);
	});
	useEffect(() => {
		// 列表滚到顶栏下面，由页面自己渐隐。
		setImmersive(true);
		return () => {
			setImmersive(false);
			setLeftSlot(null);
			setRightSlot(null);
		};
	}, [setImmersive, setLeftSlot, setRightSlot]);
	return null;
}

function AbilitiesHeaderActions({ model, onCreatePlugin, onOpenSources }: AbilitiesHeaderProps): JSX.Element {
	const { t } = useTranslation("abilities");
	// 放不下时文字先收起、只留图标，把宽度让给分类标签。
	const compact = useHeaderCrowded();
	const { batchUpdate } = model;
	return (
		<div className="flex shrink-0 items-center gap-1">
			{batchUpdate.availableCount > 0 || batchUpdate.phase === "running" ? (
				<Button variant="secondary" size="sm" onClick={batchUpdate.show}>
					{batchUpdate.phase === "running" ? (
						<>
							<span aria-hidden className="vetta-live-spin h-3.5 w-3.5" />
							{t("updateAll.progress", { done: batchUpdate.finishedCount, total: batchUpdate.rows.length })}
						</>
					) : (
						<>
							{t("updateAll.trigger")}
							<span className="tabular-nums text-amber-600 dark:text-amber-400">{batchUpdate.availableCount}</span>
						</>
					)}
				</Button>
			) : null}
			<SettingsAiAssistButtonView
				label={t("createPlugin.title")}
				onClick={onCreatePlugin}
				className={cn(compact && "[&>span:last-child]:hidden")}
			/>
			<Button
				variant="ghost"
				size={compact ? "icon-sm" : "sm"}
				onClick={onOpenSources}
				aria-label={t("sources.trigger")}
				title={compact ? t("sources.trigger") : undefined}
			>
				<span className="icon-[mdi--github] h-3.5 w-3.5" />
				{compact ? null : t("sources.trigger")}
			</Button>
			<Button
				variant="ghost"
				size="icon-sm"
				disabled={model.refreshing}
				onClick={model.refresh}
				aria-label={t("actions.refresh")}
				title={t("actions.refresh")}
			>
				<span className={cn("icon-[solar--refresh-linear] h-3.5 w-3.5", model.refreshing && "animate-spin")} />
			</Button>
			<div data-tour="capabilities-scope">
				<SegmentedControl
					items={[
						{ key: "discover" as AbilityScope, label: t("scope.discover") },
						{ key: "mine" as AbilityScope, label: t("scope.mine") },
					]}
					value={model.scope}
					onChange={model.setScope}
				/>
			</div>
		</div>
	);
}
