import { SponsorCornerCardView } from "@vetta-org/theme-ui/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { readDismissedSponsors, writeDismissedSponsors } from "./dismissed-sponsors";
import { useSponsors } from "./useSponsors";

/** 新会话页角落的赞助介绍：每个赞助商只介绍一次，已经配置过它的用户不再看到。 */
export function SponsorWelcomeCard(): JSX.Element | null {
	const { t } = useTranslation("common");
	const sponsors = useSponsors("welcome");
	const [dismissed, setDismissed] = useState(readDismissedSponsors);
	const sponsor = sponsors.find((item) => !item.configured && !dismissed.includes(item.id));
	if (!sponsor) return null;

	const dismiss = (): void => {
		const next = [...dismissed, sponsor.id];
		writeDismissedSponsors(next);
		setDismissed(next);
	};
	return (
		<div className="absolute right-5 bottom-5 z-30">
			<SponsorCornerCardView
				sponsor={{
					...sponsor,
					onOpen: () => {
						sponsor.onOpen();
						dismiss();
					},
				}}
				actionLabel={t("sponsor.learnMore")}
				closeLabel={t("sponsor.close")}
				onClose={dismiss}
			/>
		</div>
	);
}
