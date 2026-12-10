import { useTranslation } from "react-i18next";

/** Amber hatch for the experimental badge; the same stripe the storage bar uses, tinted for a small flat block. */
const BADGE_HATCH = "repeating-linear-gradient(135deg, rgb(245 158 11 / 0.22) 0 2px, transparent 2px 6px)";

/** Marks codemode as experimental wherever it shows up: entry card, turn card and detail stage. */
export function CodemodeBadge(): JSX.Element {
	const { t } = useTranslation("chat");
	return (
		<span
			className="shrink-0 bg-amber-500/10 px-1.5 py-px text-[9px] font-medium uppercase tracking-wider text-amber-600 dark:text-amber-400"
			style={{ backgroundImage: BADGE_HATCH }}
		>
			{t("codemodeTurn.badge")}
		</span>
	);
}
