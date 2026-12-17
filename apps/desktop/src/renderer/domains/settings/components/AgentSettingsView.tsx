import type { CodemodeLevel } from "@vetta/coding-agent/settings";
import { CodemodeSettingRowView, MotionSelect, SettingRow, SettingSection } from "@vetta-org/theme-ui/settings";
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
	Switch,
	TEXTAREA_FILL_CLASS,
} from "@vetta-org/ui";
import { useMemo, useState } from "react";
import { SETTINGS_SECTION } from "../registry";
import { ImageGenerationSettingsSection } from "./ImageGenerationSettingsSection";
import type { ImageGenerationSettingsModel } from "./useImageGenerationSettingsModel";
import { RuntimeConfigurationSections } from "./RuntimeConfigurationSections";
import { SessionAssistanceModelRow } from "./SessionAssistanceModelRow";
import { SwarmSettingsRows } from "./SwarmSettingsRows";
import { type AgentSettingsModel, CODEMODE_LEVELS } from "./useAgentSettingsModel";
import type { RuntimeConfigurationModel } from "./useRuntimeConfigurationModel";
import type { SessionAssistanceSettingsModel } from "./useSessionAssistanceSettingsModel";
import type { SwarmSettingsModel } from "./useSwarmSettingsModel";

const CODEMODE_CONFIGURATION_ID = "coding.experimental";
const CODEMODE_PATH = ["codemode"] as const;
const TOOLS_CONFIGURATION_ID = "coding.tools";
const TOOL_LOAD_ON_DEMAND_PATH = ["loadOnDemand"] as const;

function isCodemodeLevel(value: unknown): value is CodemodeLevel {
	return (CODEMODE_LEVELS as readonly unknown[]).includes(value);
}

export interface AgentSettingsViewProps {
	model: AgentSettingsModel;
	imageGeneration: ImageGenerationSettingsModel;
	runtimeConfiguration: RuntimeConfigurationModel;
	sessionAssistance: SessionAssistanceSettingsModel;
	swarm: SwarmSettingsModel;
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
	swarm,
}: AgentSettingsViewProps): JSX.Element {
	const personaOptions = useMemo(
		() => model.personas.map((persona) => ({ value: persona.id, label: persona.label })),
		[model.personas],
	);

	const codemodeField = runtimeConfiguration.sections
		.find((section) => section.configurationId === CODEMODE_CONFIGURATION_ID)
		?.fields.find((field) => field.path.join(".") === CODEMODE_PATH.join("."));
	const codemodeLevel: CodemodeLevel = isCodemodeLevel(codemodeField?.value) ? codemodeField.value : "prefer";

	const loadOnDemandField = runtimeConfiguration.sections
		.find((section) => section.configurationId === TOOLS_CONFIGURATION_ID)
		?.fields.find((field) => field.path.join(".") === TOOL_LOAD_ON_DEMAND_PATH.join("."));

	// Codemode 与工具加载已归入顶部「功能增强」分组，避免下方通用运行时分区重复渲染。
	const remainingRuntimeConfiguration = useMemo<RuntimeConfigurationModel>(
		() => ({
			...runtimeConfiguration,
			sections: runtimeConfiguration.sections
				.map((section) => {
					const filteredFields = section.fields.filter((field) => {
						const pathKey = field.path.join(".");
						if (section.configurationId === CODEMODE_CONFIGURATION_ID && pathKey === CODEMODE_PATH.join(".")) {
							return false;
						}
						if (section.configurationId === TOOLS_CONFIGURATION_ID && pathKey === TOOL_LOAD_ON_DEMAND_PATH.join(".")) {
							return false;
						}
						return true;
					});
					return {
						...section,
						fields: filteredFields.map((field, index) => ({ ...field, border: index < filteredFields.length - 1 })),
					};
				})
				.filter((section) => section.fields.length > 0),
		}),
		[runtimeConfiguration],
	);

	return (
		<div className="mx-auto w-full max-w-[680px] px-8 pt-2 pb-4">
			<SettingSection title={model.labels.sections.enhancements} section={SETTINGS_SECTION["agent-enhancements"]}>
				{codemodeField ? (
					<CodemodeSettingRowView
						title={model.labels.codemode.title}
						intro={model.labels.codemode.intro}
						benefitsTitle={model.labels.codemode.benefitsTitle}
						benefits={model.labels.codemode.benefits}
						costTitle={model.labels.codemode.costTitle}
						costs={model.labels.codemode.costs}
						levelsLabel={model.labels.codemode.levelsLabel}
						options={model.labels.codemode.options}
						value={codemodeLevel}
						onChange={(next) => runtimeConfiguration.actions.update(CODEMODE_CONFIGURATION_ID, CODEMODE_PATH, next)}
						footnote={model.labels.codemode.footnote}
						closeLabel={model.labels.codemode.close}
					/>
				) : null}
				{loadOnDemandField ? (
					<SettingRow title={loadOnDemandField.title} description={loadOnDemandField.description}>
						<Switch
							checked={loadOnDemandField.value === true}
							onCheckedChange={(checked) =>
								runtimeConfiguration.actions.update(TOOLS_CONFIGURATION_ID, TOOL_LOAD_ON_DEMAND_PATH, checked)
							}
							aria-label={loadOnDemandField.title}
						/>
					</SettingRow>
				) : null}
				<SettingRow title={model.labels.inputPrediction} description={model.labels.inputPredictionDescription}>
					<Switch
						checked={model.promptPredictionEnabled}
						onCheckedChange={model.actions.togglePromptPrediction}
						aria-label={model.labels.inputPrediction}
					/>
				</SettingRow>
				{/* 不随输入预测开关禁用：关闭时也能预设模型。 */}
				<SessionAssistanceModelRow model={sessionAssistance} task="promptPrediction" />
				<SettingRow title={model.labels.inputMcpReferences} description={model.labels.inputMcpReferencesDescription}>
					<Switch
						checked={model.inputMcpReferencesEnabled}
						onCheckedChange={model.actions.toggleInputMcpReferences}
						aria-label={model.labels.inputMcpReferences}
					/>
				</SettingRow>
				<SettingRow title={model.labels.agentSkill} description={model.labels.agentSkillDescription}>
					<Switch
						checked={model.agentSkillsEnabled}
						onCheckedChange={model.actions.toggleAgentSkills}
						aria-label={model.labels.agentSkill}
					/>
				</SettingRow>
				<SwarmSettingsRows model={swarm} border={false} />
			</SettingSection>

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
				<SessionAssistanceModelRow model={sessionAssistance} task="title" border={false} />
			</SettingSection>

			<ImageGenerationSettingsSection model={imageGeneration} />

			<RuntimeConfigurationSections model={remainingRuntimeConfiguration} />
		</div>
	);
}
