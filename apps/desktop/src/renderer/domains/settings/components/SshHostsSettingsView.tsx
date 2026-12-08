import { SettingsPageShellView, SettingSection } from "@vetta-org/theme-ui/settings";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { chromeButtonGroupVariant } from "@vetta-org/theme-ui/shared";
import { SETTINGS_SECTION } from "../registry";
import { SshHostDialog } from "./SshHostDialog";
import { SshHostList } from "./SshHostList";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import type { SshHostsSettingsModel } from "./useSshHostsSettingsModel";

export function SshHostsSettingsView({ model }: { model: SshHostsSettingsModel }): JSX.Element {
	const { labels, actions } = model;
	useSettingsPageHeader({
		title: labels.title,
		description: model.loading ? undefined : labels.description,
		action: model.loading ? undefined : (
			<ButtonGroup blur={false} variant={chromeButtonGroupVariant}>
				<ButtonGroupItem
					label={labels.importFromConfig}
					icon={<span className="icon-[solar--import-linear] size-3.5" aria-hidden="true" />}
					disabled={model.importing}
					onClick={() => void actions.importFromConfig()}
				/>
				<ButtonGroupItem
					label={labels.add}
					icon={<span className="icon-[solar--add-circle-linear] size-3.5" aria-hidden="true" />}
					onClick={actions.startAdd}
				/>
			</ButtonGroup>
		),
	});

	return (
		<SettingsPageShellView
			loading={model.loading}
			loadingLabel={labels.loading}
		>
			{!model.loading && (
				// title={null}：这一页不需要分组标题，不传会回落到注册表里的「主机列表」。
				<SettingSection section={SETTINGS_SECTION["ssh-hosts-list"]} title={null}>
					<SshHostDialog model={model} />
					{model.hosts.length === 0 ? (
						<div className="flex flex-col items-center gap-2 px-5 py-10 text-center">
							<span className="icon-[solar--server-linear] h-8 w-8 text-muted-foreground" />
							<p className="text-[13px] text-foreground">{labels.empty}</p>
							<p className="max-w-[360px] text-[12px] text-muted-foreground">{labels.emptyHint}</p>
						</div>
					) : (
						<SshHostList model={model} />
					)}
				</SettingSection>
			)}
		</SettingsPageShellView>
	);
}
