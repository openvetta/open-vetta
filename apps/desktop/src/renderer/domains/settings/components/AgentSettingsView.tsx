import {
	Button,
	cn,
	Dialog,
	DialogContent,
	DialogDescription,
	DialogFooter,
	DialogHeader,
	DialogTitle,
	DialogTrigger,
	TEXTAREA_FILL_CLASS,
} from "@vetta-org/ui";
import { Switch } from "@vetta-org/ui";
import { useMemo, useState } from "react";
import { SettingsAiAssist } from "../ai-assist";
import { SETTINGS_SECTION } from "../registry";
import { MotionSelect, SettingRow, SettingSection } from "@vetta-org/theme-ui/settings";
import type { AgentSettingsModel } from "./useAgentSettingsModel";
import { RuntimeConfigurationSections } from "./RuntimeConfigurationSections";
import type { RuntimeConfigurationModel } from "./useRuntimeConfigurationModel";
import { ImageGenerationSettingsSection } from "./ImageGenerationSettingsSection";
import type { ImageGenerationSettingsModel } from "./useImageGenerationSettingsModel";
import { SessionAssistanceModelRow } from "./SessionAssistanceModelRow";
import type { SessionAssistanceSettingsModel } from "./useSessionAssistanceSettingsModel";

export interface AgentSettingsViewProps {
	model: AgentSettingsModel;
	imageGeneration: ImageGenerationSettingsModel;
	runtimeConfiguration: RuntimeConfigurationModel;
	sessionAssistance: SessionAssistanceSettingsModel;
}

/** 自定义指令：设置项右侧只放一个入口按钮，点开 Dialog 编辑，点「应用」才写入；关闭未应用则放弃草稿。 */
function CustomInstructionsDialog({ model }: { model: AgentSettingsModel }): JSX.Element {
	const [open, setOpen] = useState(false);
	const close = (next: boolean) => {
		if (!next) model.actions.discardCustomPromptDraft();
		setOpen(next);
	};
	return (
		<Dialog open={open} onOpenChange={close}>
			<DialogTrigger asChild>
				<Button variant="field">
					<span className="icon-[mdi--pencil-outline] h-3.5 w-3.5 text-muted-foreground" />
					{model.labels.customInstructionsEdit}
				</Button>
			</DialogTrigger>
			<DialogContent className="sm:max-w-[520px]">
				<DialogHeader>
					<DialogTitle>{model.labels.customInstructions}</DialogTitle>
					<DialogDescription>{model.labels.customInstructionsDescription}</DialogDescription>
				</DialogHeader>
				<textarea
					value={model.customPrompt}
					onChange={(event) => model.actions.setCustomPrompt(event.target.value)}
					placeholder={model.labels.customInstructionsPlaceholder}
					className={cn(TEXTAREA_FILL_CLASS, "w-full resize-y leading-relaxed")}
					style={{ minHeight: "200px" }}
				/>
				<DialogFooter>
					<Button variant="ghost" size="sm" onClick={() => close(false)}>
						{model.labels.cancel}
					</Button>
					<Button
						variant="primary"
						size="sm"
						className="min-w-[76px]"
						disabled={!model.dirty || model.saving}
						onClick={() => void model.actions.applyPersonalization().then(() => setOpen(false))}
					>
						{model.saving ? model.labels.saving : model.labels.apply}
					</Button>
				</DialogFooter>
			</DialogContent>
		</Dialog>
	);
}

export function AgentSettingsView({
	model,
	imageGeneration,
	runtimeConfiguration,
	sessionAssistance,
}: AgentSettingsViewProps): JSX.Element {
	const personaOptions = useMemo(
		() => model.personas.map((persona) => ({ value: persona.id, label: persona.label })),
		[model.personas],
	);

	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
			<div className="mb-6 flex flex-wrap items-center justify-between gap-3">
				<h1 className="text-[20px] font-bold text-foreground">{model.labels.title}</h1>
				<SettingsAiAssist tabId="agent" />
			</div>

			<SettingSection
				title={model.labels.sections.personalization}
				section={SETTINGS_SECTION["agent-personalization"]}
				description={model.labels.agentDescription}
			>
				<SettingRow title={model.labels.persona} description={model.selectedPersona?.description}>
					<MotionSelect
						value={model.personaId}
						onValueChange={(value) => void model.actions.selectPersona(value)}
						options={personaOptions}
						placeholder={model.labels.defaultPersona}
						aria-label={model.labels.persona}
					/>
				</SettingRow>
				<SettingRow
					title={model.labels.customInstructions}
					description={model.labels.customInstructionsDescription}
				>
					<CustomInstructionsDialog model={model} />
				</SettingRow>
				<SessionAssistanceModelRow model={sessionAssistance} task="title" />
				<SettingRow title={model.labels.inputPrediction} description={model.labels.inputPredictionDescription}>
					<Switch
						checked={model.promptPredictionEnabled}
						onCheckedChange={model.actions.togglePromptPrediction}
					/>
				</SettingRow>
				{/* 不随输入预测开关禁用：关闭时也能预设模型。 */}
				<SessionAssistanceModelRow model={sessionAssistance} task="promptPrediction" />
				<SettingRow
					title={model.labels.inputMcpReferences}
					description={model.labels.inputMcpReferencesDescription}
					border={false}
				>
					<Switch
						checked={model.inputMcpReferencesEnabled}
						onCheckedChange={model.actions.toggleInputMcpReferences}
						aria-label={model.labels.inputMcpReferences}
					/>
				</SettingRow>
			</SettingSection>

			<ImageGenerationSettingsSection model={imageGeneration} />

			<div>
				<SettingSection title={model.labels.sections.experimental} section={SETTINGS_SECTION["agent-experimental"]}>
					<SettingRow
						title={model.labels.appOp}
						description={model.labels.appOpDescription}
					>
						<Switch checked={model.vettaCliEnabled} onCheckedChange={model.actions.toggleVettaCli} />
					</SettingRow>
					<SettingRow
						title={model.labels.agentSkill}
						description={model.labels.agentSkillDescription}
						border={false}
					>
						<Switch checked={model.agentSkillsEnabled} onCheckedChange={model.actions.toggleAgentSkills} />
					</SettingRow>
				</SettingSection>
			</div>

			<RuntimeConfigurationSections model={runtimeConfiguration} />
		</div>
	);
}
