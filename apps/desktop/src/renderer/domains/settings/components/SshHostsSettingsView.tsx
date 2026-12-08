import { SettingsPageShellView, SettingSection } from "@vetta-org/theme-ui/settings";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { SETTINGS_SECTION } from "../registry";
import { SshHostDialog } from "./SshHostDialog";
import { SshHostList } from "./SshHostList";
import type { SshHostsSettingsModel } from "./useSshHostsSettingsModel";

export function SshHostsSettingsView({ model }: { model: SshHostsSettingsModel }): JSX.Element {
	const { labels, actions } = model;
	return (
		<SettingsPageShellView
			title={labels.title}
			description={model.loading ? undefined : labels.description}
			loading={model.loading}
			loadingLabel={labels.loading}
		>
			{!model.loading && (
				<SettingSection
					section={SETTINGS_SECTION["ssh-hosts-list"]}
					title={
						<div className="flex items-center justify-between gap-3">
							<span>{labels.section}</span>
							<ButtonGroup blur={false} shape="square" variant="flat">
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
						</div>
					}
				>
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
