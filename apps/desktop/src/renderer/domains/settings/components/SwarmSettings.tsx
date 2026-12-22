import { SwarmSkillStage, type SwarmSkillStageTarget } from "@domains/abilities/components/swarm/SwarmSkillStage";
import { useNavigate } from "@tanstack/react-router";
import { SettingsPageShellView } from "@vetta-org/theme-ui/settings";
import { ButtonGroup, ButtonGroupItem } from "@vetta-org/ui/button-group";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SwarmSettingsSections } from "./SwarmSettingsSections";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useSwarmSettingsModel } from "./useSwarmSettingsModel";

/** 设置 → 蜂巢模式：开关与它的全部设置；蜂巢技能的新建与管理在页头右侧，和其他设置页一致。 */
export function SwarmSettings(): JSX.Element {
	const { t } = useTranslation("settings");
	const model = useSwarmSettingsModel();
	const navigate = useNavigate();
	const [skillStage, setSkillStage] = useState<SwarmSkillStageTarget | null>(null);
	useSettingsPageHeader({
		title: t("tabSwarm"),
		action: model.enabled ? (
			<ButtonGroup blur={false}>
				<ButtonGroupItem
					label={model.labels.manageSkills}
					icon={<span className="icon-[solar--widget-linear] size-3.5" aria-hidden="true" />}
					onClick={() => void navigate({ to: "/abilities" })}
				/>
				<ButtonGroupItem
					label={model.labels.createSkill}
					icon={<span className="icon-[solar--add-circle-linear] size-3.5" aria-hidden="true" />}
					onClick={() =>
						setSkillStage({ kind: "create", draft: { name: "", description: "", color: 0, body: "" } })
					}
				/>
			</ButtonGroup>
		) : undefined,
	});
	return (
		<SettingsPageShellView>
			<SwarmSettingsSections model={model} />
			{skillStage ? (
				<SwarmSkillStage
					target={skillStage}
					onCopy={(draft) => setSkillStage({ kind: "create", draft })}
					// Only the create stage opens here, and it has nothing to delete.
					onDelete={() => undefined}
					onClose={() => setSkillStage(null)}
				/>
			) : null}
		</SettingsPageShellView>
	);
}
