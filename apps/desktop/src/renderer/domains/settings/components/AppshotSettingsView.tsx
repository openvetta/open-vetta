import { MacKeyboardPreview } from "@shared/components/MacKeyboardPreview";
import { AppshotSettingsView as ThemeAppshotSettingsView } from "@vetta-org/theme-ui/settings";
import { Trans } from "react-i18next";
import { SETTINGS_SECTION } from "../registry";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { AppshotSelectValue, AppshotSettingsModel } from "./useAppshotSettingsModel";

/** Thin host adapter: i18n Trans + MacKeyboardPreview; Select is @vetta-org/ui inside theme-ui. */
export function AppshotSettingsView({ model }: { model: AppshotSettingsModel }): JSX.Element {
	useSettingsPageHeader({
		title: model.labels.title,
		// 提示气泡内部是 flex：富文本要包成一个整体，否则 `<hl>` 与文字各成一行一列。
		description: (
			<span>
				<Trans
					i18nKey="appshotPageSubtitle"
					ns="settings"
					components={{
						hl: <span className="rounded-[4px] bg-primary/10 px-1 font-medium text-primary" />,
					}}
				/>
			</span>
		),
	});

	return (
		<ThemeAppshotSettingsView
			labels={model.labels}
			gestureSection={SETTINGS_SECTION["appshot-gesture"]}
			permissionsSection={SETTINGS_SECTION["appshot-permissions"]}
			showKeyboardPreview={model.value !== "none"}
			keyboardPreview={<MacKeyboardPreview highlightKeys={model.highlightKeys} />}
			gestureValue={model.value}
			gestureOptions={model.options}
			onGestureChange={(value) => void model.actions.changeGesture(value as AppshotSelectValue)}
			accessibilityStatus={model.snapshot ? model.snapshot.accessibility : "unknown"}
			screenStatus={model.snapshot ? model.snapshot.screenRecording : "unknown"}
			onOpenOnboarding={model.actions.openOnboarding}
		/>
	);
}
