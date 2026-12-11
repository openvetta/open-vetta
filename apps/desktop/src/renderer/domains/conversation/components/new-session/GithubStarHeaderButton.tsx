import { openVettaGithub } from "@shared/github";
import { newSessionGithubStarVisibleAtom } from "@shared/store/atoms";
import { useHeaderCrowded } from "@vetta-org/theme-ui/app-shell";
import { GithubStarLink } from "@vetta-org/theme-ui/shared";
import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";

/**
 * 新会话页页头、按钮组左侧的「给 Vetta 点 Star」。外观设置里关掉后不渲染；页头挤时收成纯图标。
 * 与更新弹窗、版本介绍弹窗里的入口是同一个组件。
 */
export function GithubStarHeaderButton(): JSX.Element | null {
	const { t } = useTranslation("common");
	const visible = useAtomValue(newSessionGithubStarVisibleAtom);
	const crowded = useHeaderCrowded();
	if (!visible) return null;
	return (
		<GithubStarLink
			label={t("githubStar.label")}
			title={t("githubStar.title")}
			iconOnly={crowded}
			onClick={openVettaGithub}
			className="mr-1.5"
		/>
	);
}
