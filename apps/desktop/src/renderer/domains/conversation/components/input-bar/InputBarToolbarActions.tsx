import { MessageInput } from "@vetta-org/theme-ui/chat/MessageInputView";
import { type ReactNode, useMemo } from "react";
import { ModelSelectorFooterProvider, type ModelSelectorFooterValue } from "../model-selector-footer";
import { InputBarMention } from "./InputBarMention";
import { InputBarToolbarChipsProvider } from "./toolbar-chips-context";
import {
	InputBarActiveActions,
	InputBarAttachmentActions,
	InputBarContextAction,
	InputBarExecutionModeAction,
	InputBarSendAction,
	InputBarSkillsAction,
	InputBarSpeechAction,
	InputBarToolbarDivider,
} from "./InputBarToolbar";
import type { InputBarModel } from "./types";

export function InputBarLeadingActions({
	model,
	leading,
}: {
	readonly model: InputBarModel;
	/** 宿主的工具栏扩展动作（如新会话页的分支选择），排在命令按钮分隔线之后、附件按钮之前。 */
	readonly leading?: ReactNode;
}): JSX.Element {
	const commands = model.commands;
	const slashOpen = commands?.slashOpen ?? false;
	const attachmentsVisible = !commands || commands.slashOpen;
	const leadingVisible = Boolean(leading) && !slashOpen;
	/**
	 * 竖线只用来分组：右侧没有任何可见控件时就撤掉，避免留下悬空的断线。
	 * 已激活的胶囊、工具栏里的执行模式、命令面板展开后的图片/附件按钮都算右侧内容；
	 * 宿主扩展槽自己负责内部的分隔（例如分支 chip 自带 command 按钮右侧的竖线），
	 * 因为槽里的组件可能在加载后返回 null，这里不能仅凭传了节点就画线。
	 */
	const otherContentVisible =
		attachmentsVisible ||
		model.activeActions.length > 0 ||
		(!model.executionModeInModelMenu && model.leadingTools.length > 0);
	return (
		<InputBarToolbarChipsProvider value={model.activeActions.length > 0}>
			{/*
			 * 标记给命令区的 click-outside 判定用：否则 mousedown 先收起、
			 * 随后的 click 又打开，按钮无法关闭面板。
			 */}
			{commands ? (
				<InputBarSkillsAction
					active={commands.slashOpen}
					disabled={!model.hasSession}
					title={model.labels.toolbar.skills}
					onSelect={commands.onOpen}
				/>
			) : null}
			{model.routing ? (
				<InputBarMention model={model.routing} disabled={!model.hasSession} visible={!slashOpen} />
			) : null}
			{leadingVisible ? (
				// 不加 min-w-0：槽里的控件自己声明最窄形态（如分支 chip 只剩图标），
				// 槽再往下压只会让它们溢出、盖到右侧的胶囊上。
				<div
					className="flex shrink items-center gap-0.5 empty:hidden"
					data-input-bar-leading-slot="true"
				>
					{leading}
				</div>
			) : null}
			{commands && otherContentVisible ? <InputBarToolbarDivider /> : null}
			{/* 两组控件保持挂载、只切 display，避免展开动画首帧重建复杂 selector。 */}
			<InputBarAttachmentActions
				disabled={!model.hasSession}
				visible={attachmentsVisible}
				addImageTitle={model.labels.toolbar.addImage}
				attachFileTitle={model.labels.toolbar.attachFile}
				onSelectFiles={() => void model.actions.handleSelectFiles()}
				onSelectImages={() => void model.actions.handleSelectImages()}
			/>
			{model.executionModeInModelMenu
				? null
				: model.leadingTools.map((tool) => (
						<InputBarExecutionModeAction key={tool.kind} visible={!slashOpen} model={tool.model} />
					))}
			<InputBarActiveActions
				items={model.activeActions}
				removeHint={model.labels.capsule.removeDefault}
				groupLabel={model.labels.capsule.activeGroup}
			/>
		</InputBarToolbarChipsProvider>
	);
}

export function InputBarTrailingActions({ model }: { readonly model: InputBarModel }): JSX.Element {
	const slashOpen = model.commands?.slashOpen ?? false;
	return (
		<>
			{model.trailingTools.map((tool) => (
				<InputBarContextAction key={tool.kind} visible={!slashOpen} model={tool.model} render={tool.render} />
			))}
			{slashOpen ? null : <InputBarSpeechAction input={model.speechInput} />}
			<InputBarSendAction
				canSend={model.canSend}
				canQueue={model.sendBehavior === "queueable"}
				isEmpty={model.isEmpty}
				isStreaming={model.isStreaming}
				queueTitle={model.labels.toolbar.queue}
				pending={model.sendPending}
				onAbort={model.actions.handleAbort}
				onSend={model.actions.handleSend}
			/>
		</>
	);
}

/** Shared toolbar recipe: callers compose the model controls, common actions keep their order. */
export function InputBarToolbar({
	model,
	children,
	leading,
}: {
	readonly model: InputBarModel;
	readonly children: ReactNode;
	readonly leading?: ReactNode;
}): JSX.Element {
	const slashOpen = model.commands?.slashOpen ?? false;
	const footer = useMemo<ModelSelectorFooterValue | null>(
		() =>
			model.executionModeInModelMenu
				? { executionMode: model.leadingTools.find((tool) => tool.kind === "execution-mode")?.model, active: !slashOpen }
				: null,
		[model.executionModeInModelMenu, model.leadingTools, slashOpen],
	);
	return (
		<>
			<MessageInput.ToolbarLeading>
				<InputBarLeadingActions model={model} leading={leading} />
			</MessageInput.ToolbarLeading>
			<MessageInput.ToolbarTrailing>
				{/* 模型选择器与它左侧的插件动作一行排开；空间不够时插件动作先收进收纳。 */}
				<div className={slashOpen ? "hidden" : "flex min-w-0 shrink items-center gap-1"}>
					<ModelSelectorFooterProvider value={footer}>{children}</ModelSelectorFooterProvider>
				</div>
				<InputBarTrailingActions model={model} />
			</MessageInput.ToolbarTrailing>
		</>
	);
}
