import { SwarmSkillStage, type SwarmSkillStageTarget } from "@domains/abilities/components/swarm/SwarmSkillStage";
import { useNavigate } from "@tanstack/react-router";
import { SettingSection, SettingsPageShellView } from "@vetta-org/theme-ui/settings";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_SECTION } from "../registry";
import { SwarmSettingsRows } from "./SwarmSettingsRows";
import { useSettingsPageHeader } from "./useSettingsPageHeader";
import { useSwarmSettingsModel } from "./useSwarmSettingsModel";

/** 设置 → 蜂巢模式：蜂群开关与它的全部设置（含新建蜂巢技能的入口）；开关关闭时只有开关一行。 */
export function SwarmSettings(): JSX.Element {
	const { t } = useTranslation("settings");
	useSettingsPageHeader({ title: t("tabSwarm") });
	const model = useSwarmSettingsModel();
	const navigate = useNavigate();
	const [skillStage, setSkillStage] = useState<SwarmSkillStageTarget | null>(null);
	return (
		<SettingsPageShellView>
			{/* 页头已是「蜂巢模式」，分组不再重复标题，只留给设置搜索定位。 */}
			<SettingSection title="" section={SETTINGS_SECTION["swarm-mode"]}>
				<SwarmSettingsRows
					model={model}
					onCreateSkill={() =>
						setSkillStage({ kind: "create", draft: { name: "", description: "", color: 0, body: "" } })
					}
					onManageSkills={() => void navigate({ to: "/abilities" })}
				/>
			</SettingSection>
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
