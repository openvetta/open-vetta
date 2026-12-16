import { lazy, memo, Suspense } from "react";
import { ActionApprovalCenter } from "../shared/action-approval/ActionApprovalCenter";
import { UiZoomHud } from "../shared/components/UiZoomHud";
import { SshPromptDialog } from "../shared/components/SshPromptDialog";
import { useAtomValue } from "jotai";
import { initialRoutePaintedAtom } from "./initial-route-paint-state";

const RootOverlayViews = lazy(() =>
	import("./RootOverlayViews").then((module) => ({ default: module.RootOverlayViews })),
);

export const RootGlobalOverlays = memo(function RootGlobalOverlays(): JSX.Element {
	const routePainted = useAtomValue(initialRoutePaintedAtom);
	return (
		<>
			{/* Keep receiving requests while the presenter chunk is loading. */}
			<ActionApprovalCenter />
			<SshPromptDialog />
			<UiZoomHud />
			{routePainted && (
				<Suspense fallback={null}>
					<RootOverlayViews />
				</Suspense>
			)}
		</>
	);
});
