import { useTranslation } from "react-i18next";

/** Amber hatch for the experimental badge; the same stripe the storage bar uses, tinted for a small pill. */
const BADGE_HATCH = "repeating-linear-gradient(135deg, rgb(245 158 11 / 0.1) 0 2px, transparent 2px 6px)";

/** Marks codemode as experimental wherever it shows up: entry card, turn card and detail stage. */
export function CodemodeBadge(): JSX.Element {
	const { t } = useTranslation("chat");
	return (
		<span
			className="shrink-0 rounded-full bg-amber-500/[0.06] px-2 py-px text-[10px] font-medium leading-4 text-amber-700/60 dark:text-amber-300/50"
			style={{ backgroundImage: BADGE_HATCH }}
		>
			{t("codemodeTurn.badge")}
		</span>
	);
}
