import { SettingRow } from "@vetta-org/theme-ui/settings";
import { Button } from "@vetta-org/ui";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SwarmGuideStage } from "./SwarmGuideStage";

/** 设置页开关下面的一行：打开「了解蜂巢模式」舞台。蜂巢模式关着时也能看。 */
export function SwarmGuideRow(): JSX.Element {
	const { t } = useTranslation("swarm");
	const [open, setOpen] = useState(false);
	return (
		<>
			<SettingRow title={t("guide.title")} border={false}>
				<Button size="sm" variant="secondary" aria-label={t("guide.title")} onClick={() => setOpen(true)}>
					{t("guide.open")}
				</Button>
			</SettingRow>
			{open ? <SwarmGuideStage onClose={() => setOpen(false)} /> : null}
		</>
	);
}
