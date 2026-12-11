import type { AppIconId } from "@/shared/app-icon";
import appIconArchitectPreview from "./assets/app-icons/architect.png";
import appIconAuditorPreview from "./assets/app-icons/auditor.png";
import appIconBinaryPreview from "./assets/app-icons/binary.png";
import appIconBlackPreview from "./assets/app-icons/black.png";
import appIconBlockPreview from "./assets/app-icons/block.png";
import appIconCodingPreview from "./assets/app-icons/coding.png";
import appIconCookPreview from "./assets/app-icons/cook.png";
import appIconDarkPreview from "./assets/app-icons/dark.png";
import appIconDefaultPreview from "./assets/app-icons/default.png";
import appIconDesignPreview from "./assets/app-icons/design.png";
import appIconDropletPreview from "./assets/app-icons/droplet.png";
import appIconErminePreview from "./assets/app-icons/ermine.png";
import appIconExecutorPreview from "./assets/app-icons/executor.png";
import appIconGamePreview from "./assets/app-icons/game.png";
import appIconLightPreview from "./assets/app-icons/light.png";
import appIconMiniPreview from "./assets/app-icons/mini.png";
import appIconOptimizerPreview from "./assets/app-icons/optimizer.png";
import appIconPenguinPreview from "./assets/app-icons/penguin.png";
import appIconPromptPreview from "./assets/app-icons/prompt.png";
import appIconRabbitPreview from "./assets/app-icons/rabbit.png";
import appIconReadPreview from "./assets/app-icons/read.png";
import appIconRedPreview from "./assets/app-icons/red.png";
import appIconResearcherPreview from "./assets/app-icons/researcher.png";
import appIconRouterPreview from "./assets/app-icons/router.png";
import appIconSleepPreview from "./assets/app-icons/sleep.png";
import appIconSportPreview from "./assets/app-icons/sport.png";
import appIconStrapPreview from "./assets/app-icons/strap.png";
import appIconStudyPreview from "./assets/app-icons/study.png";
import appIconSynthesizerPreview from "./assets/app-icons/synthesizer.png";
import appIconTranslatorPreview from "./assets/app-icons/translator.png";
import appIconTravelPreview from "./assets/app-icons/travel.png";
import appIconWorkPreview from "./assets/app-icons/work.png";

/** 每个应用图标的预览图（build/app-icons 的缩小版），设置页的图标选择器和侧边栏顶栏共用。 */
export const APP_ICON_PREVIEWS: Record<AppIconId, string> = {
	default: appIconDefaultPreview,
	penguin: appIconPenguinPreview,
	mini: appIconMiniPreview,
	strap: appIconStrapPreview,
	rabbit: appIconRabbitPreview,
	prompt: appIconPromptPreview,
	block: appIconBlockPreview,
	droplet: appIconDropletPreview,
	red: appIconRedPreview,
	black: appIconBlackPreview,
	light: appIconLightPreview,
	dark: appIconDarkPreview,
	binary: appIconBinaryPreview,
	ermine: appIconErminePreview,
	router: appIconRouterPreview,
	researcher: appIconResearcherPreview,
	architect: appIconArchitectPreview,
	executor: appIconExecutorPreview,
	auditor: appIconAuditorPreview,
	optimizer: appIconOptimizerPreview,
	synthesizer: appIconSynthesizerPreview,
	translator: appIconTranslatorPreview,
	coding: appIconCodingPreview,
	design: appIconDesignPreview,
	work: appIconWorkPreview,
	study: appIconStudyPreview,
	read: appIconReadPreview,
	game: appIconGamePreview,
	sport: appIconSportPreview,
	cook: appIconCookPreview,
	travel: appIconTravelPreview,
	sleep: appIconSleepPreview,
};
