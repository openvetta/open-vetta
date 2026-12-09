import { SettingsPageShellView, SettingSection } from "@vetta-org/theme-ui/settings";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { chromeButtonGroupVariant } from "@vetta-org/theme-ui/shared";
import { SETTINGS_SECTION } from "../registry";
import { WebhookEditorDialog } from "./WebhookEditorDialog";
import { WebhookEndpointList } from "./WebhookEndpointList";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { WebhookSettingsModel } from "./useWebhookSettingsModel";

export function WebhookSettingsView({ model }: { model: WebhookSettingsModel }): JSX.Element {
	useSettingsPageHeader({
		title: model.labels.title,
		description: model.loading ? undefined : model.labels.description,
		action: model.loading ? undefined : (
			<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
				<ButtonGroupItem
					label={model.labels.add}
					icon={<span className="icon-[mdi--plus] size-3.5" aria-hidden="true" />}
					onClick={model.actions.openCreate}
				/>
			</ButtonGroup>
		),
	});

	return (
		<SettingsPageShellView
			loading={model.loading}
			loadingLabel={model.labels.loading}
		>
			{!model.loading && (
				<>
					{/* title={null}：渠道列表不再单独起标题。 */}
					<SettingSection section={SETTINGS_SECTION["webhook-channels"]} title={null}>
						<WebhookEndpointList model={model} />
					</SettingSection>
					<WebhookEditorDialog model={model} />
				</>
			)}
		</SettingsPageShellView>
	);
}
