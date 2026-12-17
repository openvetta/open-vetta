import { AgentSettingsView } from "./AgentSettingsView";
import { useImageGenerationSettingsModel } from "./useImageGenerationSettingsModel";
import { useAgentSettingsModel } from "./useAgentSettingsModel";
import { useRuntimeConfigurationModel } from "./useRuntimeConfigurationModel";
import { useSessionAssistanceSettingsModel } from "./useSessionAssistanceSettingsModel";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useSwarmSettingsModel } from "./useSwarmSettingsModel";

export function AgentSettings(): JSX.Element {
	const model = useAgentSettingsModel();
	useSettingsPageHeader({ title: model.labels.title });
	return (
		<AgentSettingsView
			model={model}
			imageGeneration={useImageGenerationSettingsModel()}
			runtimeConfiguration={useRuntimeConfigurationModel()}
			sessionAssistance={useSessionAssistanceSettingsModel()}
			swarm={useSwarmSettingsModel()}
		/>
	);
}
