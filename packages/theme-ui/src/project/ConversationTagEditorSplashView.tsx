import { cn } from "@vetta-org/ui/utils";
import { type JSX, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { SplashPanel } from "../overlays/SplashPanel";
import { SplashFooter, SplashInputHeader, SplashNotice, SplashStep, SplashTitleHeader } from "../overlays/SplashParts";

export interface ConversationTagEditorTagView {
	readonly id: string;
	readonly name: string;
	readonly color: string;
	/** 已翻译好的「将从 N 个会话中移除」提示；视图层不碰 i18n。 */
	readonly removeHint: string;
}

export interface ConversationTagEditorSplashViewLabels {
	readonly createTitle: string;
	readonly manageTitle: string;
	readonly namePlaceholder: string;
	readonly colorLabel: string;
	readonly customColor: string;
	readonly emptyNameError: string;
	readonly create: string;
	readonly newTag: string;
	readonly remove: string;
	readonly empty: string;
	readonly back: string;
	readonly hintBack: string;
	readonly hintClose: string;
}

export interface ConversationTagEditorSplashViewProps {
	readonly open: boolean;
	/** create 自右键菜单的「新标签」进入，直接是新建这一步；manage 自「管理标签…」进入。 */
	readonly mode: "create" | "manage";
	readonly tags: readonly ConversationTagEditorTagView[];
	readonly presetColors: readonly string[];
	readonly labels: ConversationTagEditorSplashViewLabels;
	readonly onCreate: (input: { name: string; color: string }) => void;
	readonly onRename: (input: { id: string; name: string }) => void;
	readonly onRecolor: (input: { id: string; color: string }) => void;
	readonly onRemove: (tagId: string) => void;
	readonly onClose: () => void;
}

/**
 * 自定义色走原生 `<input type="color">`：在 macOS 上打开的就是系统取色面板
 * （色轮 / 吸管 / 调色板），跨平台都落到各自的系统实现，无需自研 HSV 取色器。
 */
function NativeColorInput({
	color,
	label,
	className,
	onSelect,
	children,
}: {
	color: string;
	label: string;
	className?: string;
	onSelect: (color: string) => void;
	children?: ReactNode;
}): JSX.Element {
	return (
		<label
			title={label}
			className={cn("relative flex shrink-0 cursor-pointer items-center justify-center rounded-full", className)}
		>
			{children}
			<input
				type="color"
				aria-label={label}
				value={color}
				onChange={(event) => onSelect(event.target.value)}
				className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
			/>
		</label>
	);
}

const SELECTED_SWATCH_CLASS = "outline-2 outline-offset-2 outline-primary";

function TagRow({
	tag,
	labels,
	onRename,
	onRecolor,
	onRemove,
}: {
	tag: ConversationTagEditorTagView;
	labels: ConversationTagEditorSplashViewLabels;
} & Pick<ConversationTagEditorSplashViewProps, "onRename" | "onRecolor" | "onRemove">): JSX.Element {
	return (
		<div className="group/tag-row flex h-9 items-center gap-1.5 rounded-lg px-1.5 transition-colors focus-within:bg-primary/10 hover:bg-primary/10">
			<NativeColorInput
				color={tag.color}
				label={`${labels.colorLabel} ${tag.name}`}
				className="size-6"
				onSelect={(color) => onRecolor({ id: tag.id, color })}
			>
				<span aria-hidden="true" className="size-3 rounded-full" style={{ backgroundColor: tag.color }} />
			</NativeColorInput>
			<input
				// 外部改名（另一个窗口）后重建，避免留着旧名字。
				key={tag.name}
				type="text"
				aria-label={`${labels.namePlaceholder} ${tag.name}`}
				defaultValue={tag.name}
				autoComplete="off"
				spellCheck={false}
				className="h-full min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none"
				onBlur={(event) => {
					const next = event.target.value.trim();
					if (next && next !== tag.name) onRename({ id: tag.id, name: next });
					else event.target.value = tag.name;
				}}
				onKeyDown={(event) => {
					if (event.nativeEvent.isComposing) return;
					if (event.key === "Enter") event.currentTarget.blur();
					if (event.key === "Escape") {
						// 编辑中的 Esc 只放弃这次改名，不关闭整个面板。
						event.preventDefault();
						event.stopPropagation();
						event.currentTarget.value = tag.name;
						event.currentTarget.blur();
					}
				}}
			/>
			<button
				type="button"
				title={tag.removeHint}
				aria-label={`${labels.remove} ${tag.name}`}
				onClick={() => onRemove(tag.id)}
				className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 outline-none transition hover:bg-destructive/10 hover:text-destructive focus-visible:opacity-100 group-hover/tag-row:opacity-100"
			>
				<span aria-hidden="true" className="icon-[solar--trash-bin-trash-linear] size-4" />
			</button>
		</div>
	);
}

function FooterButton({
	children,
	className,
	onClick,
}: { children: ReactNode; className?: string; onClick: () => void }): JSX.Element {
	return (
		<button
			type="button"
			onClick={onClick}
			className={cn(
				"flex items-center gap-1 rounded-md px-1.5 py-1 text-[12px] text-foreground outline-none transition-colors hover:bg-primary/10 focus-visible:bg-primary/10",
				className,
			)}
		>
			{children}
		</button>
	);
}

function TagEditorSteps({
	mode,
	tags,
	presetColors,
	labels,
	onCreate,
	onRename,
	onRecolor,
	onRemove,
	onClose,
}: Omit<ConversationTagEditorSplashViewProps, "open">): JSX.Element {
	const [creating, setCreating] = useState(mode === "create");
	const [name, setName] = useState("");
	const [color, setColor] = useState(presetColors[0] ?? "#ff5f57");
	const [error, setError] = useState("");

	const leaveCreate = (): void => {
		if (mode === "create") return onClose();
		setCreating(false);
		setName("");
		setError("");
	};
	const submit = (): void => {
		const trimmed = name.trim();
		if (!trimmed) return setError(labels.emptyNameError);
		onCreate({ name: trimmed, color });
		leaveCreate();
	};

	const escapeRef = useRef<() => void>(onClose);
	escapeRef.current = creating ? leaveCreate : onClose;
	// 用 layout effect 与面板同时挂上：useEffect 会晚于面板出现，机器忙时这段空隙里按的 Esc 会丢。
	useLayoutEffect(() => {
		const listener = (event: KeyboardEvent): void => {
			if (event.key !== "Escape" || event.isComposing) return;
			event.preventDefault();
			escapeRef.current();
		};
		window.addEventListener("keydown", listener);
		return () => window.removeEventListener("keydown", listener);
	}, []);

	if (creating) {
		const isCustomColor = !presetColors.includes(color);
		return (
			<SplashStep stepKey="create">
				<SplashInputHeader
					icon="icon-[solar--tag-linear]"
					label={labels.createTitle}
					placeholder={labels.namePlaceholder}
					value={name}
					invalid={Boolean(error)}
					onBack={mode === "manage" ? leaveCreate : undefined}
					backLabel={labels.back}
					onChange={(value) => {
						setName(value);
						setError("");
					}}
					onSubmit={submit}
				/>
				<div role="group" aria-label={labels.colorLabel} className="flex flex-wrap items-center gap-3 px-4 pb-4 pt-1">
					{presetColors.map((preset) => (
						<button
							key={preset}
							type="button"
							aria-label={preset}
							aria-pressed={preset === color}
							onClick={() => setColor(preset)}
							className={cn("size-5 shrink-0 rounded-full", preset === color && SELECTED_SWATCH_CLASS)}
							style={{ backgroundColor: preset }}
						/>
					))}
					<NativeColorInput
						color={color}
						label={labels.customColor}
						className={cn("size-5", isCustomColor && SELECTED_SWATCH_CLASS)}
						onSelect={setColor}
					>
						{isCustomColor ? (
							<span aria-hidden="true" className="size-5 rounded-full" style={{ backgroundColor: color }} />
						) : (
							<span aria-hidden="true" className="icon-[solar--palette-linear] size-4 text-muted-foreground" />
						)}
					</NativeColorInput>
				</div>
				{error ? <SplashNotice tone="error">{error}</SplashNotice> : null}
				<SplashFooter>
					<span>{mode === "manage" ? labels.hintBack : labels.hintClose}</span>
					<FooterButton className="-mr-1.5 ml-auto" onClick={submit}>
						{labels.create}
					</FooterButton>
				</SplashFooter>
			</SplashStep>
		);
	}

	return (
		<SplashStep stepKey="manage">
			<SplashTitleHeader title={labels.manageTitle} />
			<div className="max-h-[min(420px,56vh)] min-h-0 overflow-y-auto overscroll-contain px-2 pb-1.5">
				{tags.length === 0 ? (
					<p className="px-3 py-10 text-center text-[13px] text-muted-foreground">{labels.empty}</p>
				) : (
					tags.map((tag) => (
						<TagRow
							key={tag.id}
							tag={tag}
							labels={labels}
							onRename={onRename}
							onRecolor={onRecolor}
							onRemove={onRemove}
						/>
					))
				)}
			</div>
			<SplashFooter>
				<FooterButton className="-ml-1.5" onClick={() => setCreating(true)}>
					<span aria-hidden="true" className="icon-[solar--add-circle-linear] size-3.5" />
					{labels.newTag}
				</FooterButton>
				<span className="ml-auto">{labels.hintClose}</span>
			</SplashFooter>
		</SplashStep>
	);
}

/** 标签的新建与管理，和「添加项目」「管理会话」用同一套居中面板；步骤状态随面板关闭而丢弃。 */
export function ConversationTagEditorSplashView({ open, ...steps }: ConversationTagEditorSplashViewProps): JSX.Element {
	return (
		<SplashPanel
			open={open}
			onClose={steps.onClose}
			label={steps.mode === "create" ? steps.labels.createTitle : steps.labels.manageTitle}
			width="440px"
		>
			<TagEditorSteps {...steps} />
		</SplashPanel>
	);
}
