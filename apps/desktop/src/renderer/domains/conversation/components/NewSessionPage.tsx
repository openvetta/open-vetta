import { OrphanRemoteProjectGuard } from "@domains/project/components/orphan-remote/OrphanRemoteProjectGuard";
import { pageHeaderImmersiveAtom, pageHeaderRightSlotAtom } from "@shared/store/atoms";
import { useSearch } from "@tanstack/react-router";
import { useThemeSurface } from "@vetta-org/theme-sdk/appearance";
import { useSetAtom } from "jotai";
import { useEffect, useMemo } from "react";
import { NewSessionHeaderActions } from "./new-session/NewSessionHeaderActions";
import { NewSessionPageView } from "./new-session/NewSessionPageView";
import { useNewSessionPageModel } from "./new-session/useNewSessionPageModel";

export function NewSessionPage(): JSX.Element {
	const search = useSearch({ strict: false }) as { cwd?: string };
	const cwd = search.cwd ? decodeURIComponent(search.cwd) : null;
	return (
		<OrphanRemoteProjectGuard cwd={cwd}>
			<NewSessionPageContent cwd={cwd} />
		</OrphanRemoteProjectGuard>
	);
}

function NewSessionPageContent({ cwd }: { readonly cwd: string | null }): JSX.Element {
	const surface = useThemeSurface("chat.newSessionPage");
	const model = useNewSessionPageModel();
	const setHeaderRightSlot = useSetAtom(pageHeaderRightSlotAtom);
	const setHeaderImmersive = useSetAtom(pageHeaderImmersiveAtom);

	const headerActions = useMemo(
		() => (
			<NewSessionHeaderActions
				activityOpen={model.activityOpen}
				onToggleActivity={model.onToggleActivity}
				onTogglePin={model.onTogglePin}
				panelTitle={model.panelTitle}
				pinTitle={model.pinTitle}
				pinned={model.pinned}
				cwd={cwd}
			/>
		),
		[
			model.activityOpen,
			model.onToggleActivity,
			model.onTogglePin,
			model.panelTitle,
			model.pinTitle,
			model.pinned,
			cwd,
		],
	);

	useEffect(() => {
		setHeaderRightSlot(headerActions);
		return () => setHeaderRightSlot(null);
	}, [headerActions, setHeaderRightSlot]);

	// 沉浸式顶栏：背景从窗口第一像素铺到边缘，与会话页一致。
	useEffect(() => {
		setHeaderImmersive(true);
		return () => setHeaderImmersive(false);
	}, [setHeaderImmersive]);

	return <NewSessionPageView {...model} className={surface?.rootClassName} />;
}
