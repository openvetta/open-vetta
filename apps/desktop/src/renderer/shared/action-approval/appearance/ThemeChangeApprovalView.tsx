import { ThemeChangeApprovalView as ThemeThemeChangeApprovalView } from "@vetta-org/theme-ui/action-approval/ThemeChangeApprovalView";
import { AppearanceActionPicker } from "./AppearanceActionPicker";
import type { ThemeChangeApprovalModel } from "./useThemeChangeApprovalModel";

export function ThemeChangeApprovalView(model: ThemeChangeApprovalModel): JSX.Element {
	return (
		<ThemeThemeChangeApprovalView
			{...model.stage}
			picker={
				<AppearanceActionPicker
					mode={model.mode}
					themeId={model.themeId}
					onModeChange={model.onModeChange}
					onThemeChange={model.onThemeChange}
				/>
			}
		/>
	);
}
