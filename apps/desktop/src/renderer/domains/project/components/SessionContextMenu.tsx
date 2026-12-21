import type { SessionInfo } from "@shared/store/atoms";
import { SessionContextMenuView } from "@vetta-org/theme-ui/project/SessionContextMenuView";
import { createPortal } from "react-dom";
import { useSessionContextMenuModel } from "../hooks/useSessionContextMenuModel";

import { useMoveSpaceMenu } from "../hooks/useMoveSpaceMenu";

interface SessionContextMenuProps {
	x: number;
	y: number;
	session: SessionInfo;
	allowMutations: boolean;
	canTag: boolean;
	independent?: boolean;
	onClose: () => void;
	onDelete: (session: SessionInfo) => void;
}

export function SessionContextMenu({
	x,
	y,
	session,
	allowMutations,
	canTag,
	independent,
	onClose,
	onDelete,
}: SessionContextMenuProps): JSX.Element {
	const model = useSessionContextMenuModel(session, allowMutations, canTag, onClose, onDelete);
	const move = useMoveSpaceMenu(
		independent && !model.archived
			? { kind: "conversation", key: session.path }
			: undefined,
		onClose,
	);
	return createPortal(<SessionContextMenuView {...model} extraItems={move ? [...(model.extraItems ?? []), move] : model.extraItems} x={x} y={y} />, document.body);
}
