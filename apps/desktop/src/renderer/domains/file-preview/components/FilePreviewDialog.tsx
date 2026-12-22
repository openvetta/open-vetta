import { useThemeComponent } from "@vetta-org/theme-sdk";
import { createPortal } from "react-dom";
import { useFilePreviewDialogModel } from "../hooks/useFilePreviewDialogModel";
import { FilePreviewDialogView } from "./FilePreviewDialogView";

export function FilePreviewDialog(): JSX.Element {
	const model = useFilePreviewDialogModel();
	const ThemedFilePreviewDialogView = useThemeComponent("root.filePreviewDialogView", FilePreviewDialogView);
	// Portal to body: RootGlobalOverlays sits inside AppFrame's isolate stacking context, while
	// stage dialogs (Radix portals) render under body. Without this the lightbox opens below them.
	return createPortal(<ThemedFilePreviewDialogView {...model} />, document.body);
}
