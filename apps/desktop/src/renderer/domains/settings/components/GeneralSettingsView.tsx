import { NOTIFICATION_SOUND_WAVEFORMS } from "@shared/audio/notification-sound-waveforms";
import { openVettaGithub } from "@shared/github";
import { useUpdateCheckerModel } from "@shared/hooks/useUpdateCheckerModel";
import { UpdateCheckerAction } from "@vetta-org/theme-ui/overlays";
import { GeneralSettingsView as ThemeGeneralSettingsView } from "@vetta-org/theme-ui/settings";
import { BUILTIN_NOTIFICATION_SOUND_IDS, isBuiltinNotificationSoundId } from "@/shared/notification-preferences";
import { SETTINGS_SECTION } from "../registry";
import { ProxySettingsSection } from "./ProxySettingsSection";
import type { GeneralSettingsModel } from "./useGeneralSettingsModel";
import { useProxySettingsModel } from "./useProxySettingsModel";

export interface GeneralSettingsViewProps {
	model: GeneralSettingsModel;
}

/** Thin host adapter: model + updater pieces for SettingRow (no components/ui host chrome). */
export function GeneralSettingsView({ model }: GeneralSettingsViewProps): JSX.Element {
	const updates = useUpdateCheckerModel();
	const proxy = useProxySettingsModel();

	return (
		<ThemeGeneralSettingsView
			labels={model.labels}
			sections={{
				basics: SETTINGS_SECTION["general-basics"],
				notifications: SETTINGS_SECTION["general-notifications"],
				app: SETTINGS_SECTION["general-app"],
				developer: SETTINGS_SECTION["general-developer"],
			}}
			workspacePath={model.workspacePath}
			onSelectWorkspace={() => void model.actions.selectWorkspace()}
			onResetWorkspace={() => void model.actions.resetWorkspace()}
			updatesDescription={updates.statusText}
			updatesAction={
				<UpdateCheckerAction
					checking={updates.checking}
					labels={updates.labels}
					onCheck={updates.onCheck}
					onViewCurrent={updates.onViewCurrent}
					phase={updates.phase}
					progress={updates.progress}
				/>
			}
			executionMode={model.executionMode}
			onExecutionModeChange={(mode) => void model.actions.changeExecutionMode(mode)}
			sandboxUnavailableReason={model.sandboxUnavailableReason}
			linkOpenTarget={model.linkOpenTarget}
			onLinkOpenTargetChange={model.actions.changeLinkOpenTarget}
			notifications={{
				sectionTitle: model.labels.sections.notifications,
				labels: {
					systemNotifications: model.labels.systemNotifications,
					systemNotificationsDescription: model.labels.systemNotificationsDescription,
					soundNotifications: model.labels.notificationSound,
					soundNotificationsDescription: model.labels.notificationSoundDescription,
					soundTiming: model.labels.notificationSoundTiming,
					soundPicker: model.labels.notificationSoundPicker,
					soundPickerDescription: model.labels.notificationSoundPickerDescription,
					close: model.labels.notificationSoundPickerClose,
					scopes: model.labels.notificationScopes,
				},
				notificationsEnabled: model.notificationsEnabled,
				soundEnabled: model.notificationPreferences.soundEnabled,
				soundScope: model.notificationPreferences.soundScope,
				onNotificationsEnabledChange: model.actions.toggleNotifications,
				onSoundEnabledChange: model.actions.toggleSound,
				onSoundScopeChange: model.actions.changeNotificationSoundScope,
				soundOptions: BUILTIN_NOTIFICATION_SOUND_IDS.map((id) => ({
					id,
					label: model.labels.notificationSounds[id],
					description: model.labels.notificationSoundDescriptions[id],
					...NOTIFICATION_SOUND_WAVEFORMS[id],
				})),
				soundId: model.notificationSoundId,
				soundPlayback: model.notificationSoundPlayback,
				onSoundSelect: (soundId) => {
					if (isBuiltinNotificationSoundId(soundId)) model.actions.changeNotificationSound(soundId);
				},
			}}
			debugMode={model.debugMode}
			onDebugChange={model.actions.toggleDebug}
			onExportDiagnostics={model.actions.exportDiagnostics}
			onStartAppGuide={model.actions.startAppGuide}
			onOpenGithub={openVettaGithub}
			networkSection={<ProxySettingsSection model={proxy} />}
		/>
	);
}
