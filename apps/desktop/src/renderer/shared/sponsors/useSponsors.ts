import type { SponsorInfo, SponsorPlacement, SponsorText } from "@preload/api.js";
import type { SponsorView } from "@vetta-org/theme-ui/shared";
import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

export interface SponsorItem extends SponsorView {
	readonly id: string;
	readonly configured: boolean;
	/** 这家在预设服务商里对应的 ID；没有可启用的服务时为空。 */
	readonly providerId?: string;
}

/** 某个展示位当前要展示的赞助商。读不到时为空，展示位整个不出现。 */
export function useSponsors(placement: SponsorPlacement, enabled = true): readonly SponsorItem[] {
	const { t, i18n } = useTranslation("common");
	const [sponsors, setSponsors] = useState<readonly SponsorInfo[]>([]);

	useEffect(() => {
		if (!enabled) return;
		let cancelled = false;
		const load = (): void => {
			window.vetta.sponsors
				.list()
				.then((next) => {
					if (!cancelled) setSponsors(next);
				})
				.catch((error: unknown) => console.warn("[sponsors] 读取赞助配置失败：", error));
		};
		load();
		const unsubscribe = window.vetta.sponsors.onChanged(load);
		return () => {
			cancelled = true;
			unsubscribe();
		};
	}, [enabled]);

	return useMemo(() => {
		const text = (value: SponsorText): string => (i18n.language.startsWith("zh") ? value.zh : value.en);
		return sponsors.flatMap((sponsor) => {
			const url = sponsor.links[placement];
			if (!url) return [];
			return [
				{
					id: sponsor.id,
					configured: sponsor.configured,
					providerId: sponsor.providerId,
					name: sponsor.name,
					tagline: text(sponsor.tagline),
					...(sponsor.offer ? { offer: text(sponsor.offer) } : {}),
					icon: sponsor.icon,
					badge: t("sponsor.badge"),
					onOpen: () => void window.vetta.shell.openExternal(url),
				},
			];
		});
	}, [i18n.language, placement, sponsors, t]);
}
