import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { dismissToast, showToast } from "../store/toast-atoms";
import { readDismissedSponsors, writeDismissedSponsors } from "./dismissed-sponsors";
import { useSponsors } from "./useSponsors";

/**
 * 新会话页的赞助介绍，用全局提示展示：每个赞助商只介绍一次，已经配置过它的用户不再看到。
 * 离开页面时收起，但只有用户关掉或点开才算看过。
 */
export function SponsorWelcomeToast(): null {
	const { t } = useTranslation("common");
	const sponsors = useSponsors("welcome");
	const [dismissed, setDismissed] = useState(readDismissedSponsors);
	const sponsor = sponsors.find((item) => !item.configured && !dismissed.includes(item.id));

	useEffect(() => {
		if (!sponsor) return;
		const markSeen = (): void => {
			const next = [...readDismissedSponsors(), sponsor.id];
			writeDismissedSponsors(next);
			setDismissed(next);
		};
		const id = showToast({
			key: `sponsor:${sponsor.id}`,
			icon: sponsor.icon,
			title: `${sponsor.name} · ${sponsor.badge}`,
			message: [sponsor.tagline, sponsor.offer].filter(Boolean).join("\n"),
			durationMs: 0,
			action: {
				label: t("sponsor.learnMore"),
				onClick: () => {
					sponsor.onOpen();
					markSeen();
				},
			},
			onClose: markSeen,
		});
		return () => dismissToast(id);
	}, [sponsor, t]);

	return null;
}
