import { isMac } from "@shared/lib/platform";

export type SetupWizardStepId = "permissions" | "languageAppearance" | "executionMode" | "sessionGrouping" | "welcome";

/** macOS: language/appearance → permissions → executionMode → sessionGrouping → welcome; other platforms skip permissions. */
export function getSetupWizardSteps(): readonly SetupWizardStepId[] {
	return isMac
		? ["languageAppearance", "permissions", "executionMode", "sessionGrouping", "welcome"]
		: ["languageAppearance", "executionMode", "sessionGrouping", "welcome"];
}
