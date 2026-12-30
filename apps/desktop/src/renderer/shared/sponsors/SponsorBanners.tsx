import type { SponsorPlacement } from "@preload/api.js";
import { SponsorBannerView } from "@vetta-org/theme-ui/shared";
import { useSponsors } from "./useSponsors";

export function SponsorBanners({ placement }: { readonly placement: SponsorPlacement }): JSX.Element | null {
	const sponsors = useSponsors(placement);
	if (sponsors.length === 0) return null;
	return (
		<div className="mt-6 space-y-2">
			{sponsors.map((sponsor) => (
				<SponsorBannerView key={sponsor.id} sponsor={sponsor} />
			))}
		</div>
	);
}
