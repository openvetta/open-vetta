import { Dialog } from "radix-ui";
import type { JSX, ReactNode } from "react";
import { ButtonGroup, ButtonGroupItem, cn } from "@vetta-org/ui";
import { StageDialogContent } from "../shared/StageDialogContent";
import { SettingSection, settingRowDividerClass, type SettingSectionMeta } from "./SettingChrome";

export interface SpacesFeatureView {
	readonly icon: string;
	readonly title: string;
	readonly description: string;
}

export interface SpacesSettingsViewItem {
	readonly id: string;
	readonly name: string;
	readonly icon: ReactNode;
}

export interface SpacesSettingsViewLabels {
	/** 顶部一句话：工作空间是什么，同时作为教程弹窗的说明。 */
	readonly subtitle: string;
	readonly featuresTitle: string;
	readonly close: string;
	readonly edit: (name: string) => string;
	readonly remove: (name: string) => string;
	/** 主工作空间固定存在，只有名称与图标，没有移动、编辑和移除动作。 */
	readonly main: SpacesSettingsViewItem;
}

export interface SpacesSettingsViewProps {
	readonly labels: SpacesSettingsViewLabels;
	readonly section: SettingSectionMeta;
	/** 教程内容：工作空间怎么用、会影响什么。由页头的「使用教程」打开。 */
	readonly features: readonly SpacesFeatureView[];
	readonly spaces: readonly SpacesSettingsViewItem[];
	/** 教程弹窗受控状态；入口在页头按钮组里。 */
	readonly guideOpen: boolean;
	readonly onGuideOpenChange: (open: boolean) => void;
	readonly onEdit: (id: string) => void;
	readonly onRemove: (id: string) => void;
	readonly onReorder: (sourceId: string, targetId: string) => void;
}

function SpaceIconBadge({ children }: { children: ReactNode }): JSX.Element {
	return (
		<span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground">
			{children}
		</span>
	);
}

/**
 * 设置 → 工作空间。
 *
 * 只看列表的话，用户不知道工作空间是「侧栏分组」还是会挪动磁盘上的目录，也找不到切换入口；
 * 所以把这套讲解收进页头的「使用教程」舞台，列表本身只留管理。
 */
export function SpacesSettingsView({
	labels,
	section,
	features,
	spaces,
	guideOpen,
	onGuideOpenChange,
	onEdit,
	onRemove,
	onReorder,
}: SpacesSettingsViewProps): JSX.Element {
	return (
		<>
			<Dialog.Root open={guideOpen} onOpenChange={onGuideOpenChange}>
				<StageDialogContent
					closeLabel={labels.close}
					onOpenAutoFocus={(event) => event.preventDefault()}
					artwork={
						// 和智能体/项目选择同一套舞台语言：左列一张张独立卡片，右列讲这是什么。
						<ul className="flex w-[min(420px,calc(100vw-64px))] flex-col gap-2 p-1.5">
							{features.map((feature) => (
								<li key={feature.title} className="flex items-start gap-3 rounded-xl bg-muted px-4 py-3.5 dark:bg-card">
									<span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
										<span aria-hidden="true" className={cn(feature.icon, "size-5")} />
									</span>
									<div className="min-w-0 flex-1 pt-0.5">
										<div className="text-[13px] font-medium text-foreground">{feature.title}</div>
										<p className="mt-0.5 text-[12px] leading-relaxed text-muted-foreground">
											{feature.description}
										</p>
									</div>
								</li>
							))}
						</ul>
					}
				>
					<Dialog.Title className="text-[20px] font-semibold text-foreground">{labels.featuresTitle}</Dialog.Title>
					<Dialog.Description className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
						{labels.subtitle}
					</Dialog.Description>
				</StageDialogContent>
			</Dialog.Root>

			<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
				<SettingSection section={section} title={null}>
					<div className={cn("relative flex items-center gap-3 px-4 py-3.5", settingRowDividerClass)}>
						<SpaceIconBadge>{labels.main.icon}</SpaceIconBadge>
						<div className="min-w-0 flex-1 text-[13px] font-medium text-foreground">{labels.main.name}</div>
					</div>
					{spaces.map((space) => (
						<div
							key={space.id}
							className={cn("relative flex items-center gap-2 px-4 py-3", settingRowDividerClass)}
							draggable
							onDragStart={(event) => event.dataTransfer.setData("application/x-vetta-space", space.id)}
							onDragOver={(event) => event.preventDefault()}
							onDrop={(event) => {
								event.preventDefault();
								onReorder(event.dataTransfer.getData("application/x-vetta-space"), space.id);
							}}
						>
							<span
								aria-hidden="true"
								className="icon-[tabler--grip-vertical] size-4 shrink-0 cursor-grab text-muted-foreground/60"
							/>
							<SpaceIconBadge>{space.icon}</SpaceIconBadge>
							<div className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">{space.name}</div>
							<ButtonGroup blur={false} shape="square" variant="flat">
								<ButtonGroupItem
									title={labels.edit(space.name)}
									aria-label={labels.edit(space.name)}
									icon={<span className="icon-[solar--pen-2-linear] size-3.5" aria-hidden="true" />}
									onClick={() => onEdit(space.id)}
								/>
								<ButtonGroupItem
									title={labels.remove(space.name)}
									aria-label={labels.remove(space.name)}
									icon={
										<span
											className="icon-[solar--trash-bin-minimalistic-linear] size-3.5"
											aria-hidden="true"
										/>
									}
									className="hover:text-destructive"
									onClick={() => onRemove(space.id)}
								/>
							</ButtonGroup>
						</div>
					))}
				</SettingSection>
			</div>
		</>
	);
}
