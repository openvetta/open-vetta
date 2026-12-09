import { ArchivedProjectsSettingsView as ThemeArchivedProjectsSettingsView } from "@vetta-org/theme-ui/settings";
import { chromeButtonGroupVariant } from "@vetta-org/theme-ui/shared";
import { settingsOverlayAtom } from "@shared/store/atoms";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { useSetAtom } from "jotai";
import { useCallback, useEffect, useRef, useState } from "react";
import { SETTINGS_SECTION } from "../registry";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { ArchivedProjectsSettingsModel } from "./useArchivedProjectsSettingsModel";

export interface ArchivedProjectsSettingsViewProps {
	model: ArchivedProjectsSettingsModel;
}

export function ArchivedProjectsSettingsView({ model }: ArchivedProjectsSettingsViewProps): JSX.Element {
	const [selecting, setSelecting] = useState(false);
	const setOverlay = useSetAtom(settingsOverlayAtom);
	const selectedCount = model.selected.size;
	const allSelected = model.projects.length > 0 && selectedCount === model.projects.length;
	// 悬浮层写进全局覆盖层后，设置页会重渲染并把本组件也重渲染一遍；
	// 处理器与文案都从 ref 里取最新值，effect 只依赖原始值，避免自己触发自己。
	const latest = useRef(model);
	latest.current = model;

	const exitSelection = useCallback(() => {
		setSelecting(false);
		latest.current.actions.clearSelection();
	}, []);

	useEffect(() => {
		if (!selecting) {
			setOverlay(null);
			return;
		}
		const current = latest.current;
		setOverlay(
			<>
				<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
					<ButtonGroupItem
						label={allSelected ? current.labels.deselectAll : current.labels.selectAll}
						icon={<span className="icon-[solar--checklist-minimalistic-linear] size-3.5" aria-hidden="true" />}
						disabled={current.busy}
						onClick={() => latest.current.actions.toggleAll()}
					/>
				</ButtonGroup>
				<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
					<ButtonGroupItem
						label={current.labels.unarchive}
						icon={<span className="icon-[solar--archive-up-linear] size-3.5" aria-hidden="true" />}
						disabled={current.busy || selectedCount === 0}
						onClick={() => void latest.current.actions.unarchiveSelected()}
					/>
					<ButtonGroupItem
						label={current.labels.deleteProject}
						icon={<span className="icon-[solar--trash-bin-trash-linear] size-3.5" aria-hidden="true" />}
						className="hover:text-destructive"
						disabled={current.busy || selectedCount === 0}
						onClick={() => latest.current.actions.deleteSelected()}
					/>
				</ButtonGroup>
				<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
					<ButtonGroupItem
						label={current.labels.selectDone}
						icon={<span className="icon-[mdi--check] size-3.5" aria-hidden="true" />}
						onClick={exitSelection}
					/>
				</ButtonGroup>
			</>,
		);
		return () => setOverlay(null);
	}, [
		allSelected,
		exitSelection,
		model.busy,
		model.labels.selectDone,
		selectedCount,
		selecting,
		setOverlay,
	]);

	useEffect(() => () => setOverlay(null), [setOverlay]);

	useSettingsPageHeader({
		title: model.labels.title,
		action: (
			<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
				{selecting && (
					<ButtonGroupItem
						label={allSelected ? model.labels.deselectAll : model.labels.selectAll}
						icon={<span className="icon-[solar--checklist-minimalistic-linear] size-3.5" aria-hidden="true" />}
						onClick={model.actions.toggleAll}
					/>
				)}
				<ButtonGroupItem
					label={selecting ? model.labels.selectDone : model.labels.selectMode}
					icon={
						<span
							aria-hidden="true"
							className={
								selecting
									? "icon-[mdi--check] size-3.5"
									: "icon-[solar--checklist-minimalistic-linear] size-3.5"
							}
						/>
					}
					active={selecting}
					onClick={() => (selecting ? exitSelection() : setSelecting(true))}
				/>
			</ButtonGroup>
		),
	});

	return (
		// 多选时给底部操作条让出高度，滚到底也不会被它压住最后一个条目。
		<div className={selecting ? "pb-28" : undefined}>
			<ThemeArchivedProjectsSettingsView
				labels={model.labels}
				projects={model.projects}
				section={SETTINGS_SECTION["archived-list"]}
				selected={model.selected}
				selecting={selecting}
				busy={model.busy}
				failedCount={model.failedCount}
				onUnarchive={(path) => void model.actions.unarchive(path)}
				onDelete={model.actions.delete}
				onToggleSelected={model.actions.toggleSelected}
			/>
		</div>
	);
}
