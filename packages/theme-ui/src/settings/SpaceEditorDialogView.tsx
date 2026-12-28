import type { JSX } from "react";
import {
	Button,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	Switch,
} from "@vetta-org/ui";
import spaceEditorIllustrationUrl from "./assets/space-editor-illustration.webp";
import { InputField } from "./SettingsFormFields";

export interface SpaceEditorDialogViewLabels {
	readonly title: string;
	readonly description: string;
	readonly name: string;
	readonly namePlaceholder: string;
	readonly siblingProjects: string;
	readonly siblingProjectsDescription: string;
	readonly cancel: string;
	readonly save: string;
}

export interface SpaceEditorDialogViewProps {
	readonly labels: SpaceEditorDialogViewLabels;
	readonly name: string;
	/** 名称最多几个字符，输入框上方显示已用字数。 */
	readonly nameMaxLength: number;
	/** 空间内的会话能否看见同空间的兄弟项目（ADR-0159）。 */
	readonly siblingProjects: boolean;
	readonly canSave: boolean;
	readonly onNameChange: (name: string) => void;
	readonly onSiblingProjectsChange: (enabled: boolean) => void;
	readonly onCancel: () => void;
	readonly onSave: () => void;
}

export function SpaceEditorDialogView({
	labels,
	name,
	nameMaxLength,
	siblingProjects,
	canSave,
	onNameChange,
	onSiblingProjectsChange,
	onCancel,
	onSave,
}: SpaceEditorDialogViewProps): JSX.Element {
	return (
		<Dialog
			open
			onOpenChange={(open) => {
				if (!open) onCancel();
			}}
		>
			{/* 宽窗口左侧放插画；窗口窄于 sm 时只留表单，避免挤压输入区。 */}
			<DialogContent className="max-w-[min(460px,calc(100%-2rem))] gap-0 overflow-hidden p-0 sm:max-w-[min(700px,calc(100%-2rem))] sm:grid-cols-[240px_minmax(0,1fr)]">
				{/* 插画绝对定位铺满左列，高度只跟表单走，不让图片的原始比例撑高对话框。 */}
				<div aria-hidden className="relative hidden sm:block">
					<img
						src={spaceEditorIllustrationUrl}
						alt=""
						draggable={false}
						decoding="async"
						className="absolute inset-0 size-full object-cover object-[50%_62%] select-none"
					/>
				</div>
				<div className="grid gap-5 p-6">
					<DialogHeader>
						<DialogTitle>{labels.title}</DialogTitle>
						<DialogDescription>{labels.description}</DialogDescription>
					</DialogHeader>
					<form
						className="grid gap-4"
						onSubmit={(event) => {
							event.preventDefault();
							if (canSave) onSave();
						}}
					>
						<div className="grid gap-1.5">
							<div className="flex items-baseline justify-between text-[12px] text-muted-foreground">
								<span className="font-medium">{labels.name}</span>
								<span aria-hidden="true" className="tabular-nums opacity-70">
									{name.length}/{nameMaxLength}
								</span>
							</div>
							<InputField
								value={name}
								onChange={onNameChange}
								placeholder={labels.namePlaceholder}
								autoFocus
								maxLength={nameMaxLength}
								aria-label={labels.name}
							/>
						</div>
						<div className="flex items-start justify-between gap-4 rounded-lg border border-border/60 px-3 py-2.5">
							<div className="grid gap-0.5">
								<span id="space-editor-sibling-projects" className="text-[13px] font-medium text-foreground">
									{labels.siblingProjects}
								</span>
								<span className="text-[12px] leading-relaxed text-muted-foreground">
									{labels.siblingProjectsDescription}
								</span>
							</div>
							<Switch
								className="mt-0.5 shrink-0"
								checked={siblingProjects}
								onCheckedChange={onSiblingProjectsChange}
								aria-labelledby="space-editor-sibling-projects"
							/>
						</div>
						<DialogFooter>
							<Button type="button" variant="ghost" onClick={onCancel}>
								{labels.cancel}
							</Button>
							<Button type="submit" disabled={!canSave}>
								{labels.save}
							</Button>
						</DialogFooter>
					</form>
				</div>
			</DialogContent>
		</Dialog>
	);
}
