import { isMac } from "@shared/lib/platform";

export type SetupWizardStepId = "permissions" | "languageAppearance" | "executionMode" | "welcome";

/** macOS: language/appearance → permissions → executionMode → welcome; other platforms skip permissions. */
export function getSetupWizardSteps(): readonly SetupWizardStepId[] {
	return isMac
		? ["languageAppearance", "permissions", "executionMode", "welcome"]
		: ["languageAppearance", "executionMode", "welcome"];
}
