import { cn } from "@shared/lib/utils";
import type { FilePreviewItem } from "@vetta-org/theme-ui/file-preview";
import type { FilePreviewProps } from "@vetta-org/theme-ui/file-preview/host-file-preview";
import { useEffect, useMemo, useState } from "react";
import { PreviewBody } from "./PreviewContent";
import { PreviewErrorBoundary } from "./PreviewErrorBoundary";

function byteSize(data: FilePreviewProps["data"]): number {
	return data instanceof Blob ? data.size : data.byteLength;
}

/**
 * An object URL for the bytes, revoked when they change or the preview unmounts.
 * Created in an effect rather than during render: StrictMode's mount, cleanup,
 * remount cycle would otherwise revoke the URL the preview is still reading.
 */
function useObjectUrl(data: FilePreviewProps["data"]): string | null {
	const [url, setUrl] = useState<string | null>(null);
	useEffect(() => {
		const next = URL.createObjectURL(data instanceof Blob ? data : new Blob([data as BlobPart]));
		setUrl(next);
		return () => {
			URL.revokeObjectURL(next);
			setUrl(null);
		};
	}, [data]);
	return url;
}

/**
 * A file's bytes shown in place by the same previewer the file panel uses:
 * plugin-registered formats (documents, sheets, PDF, images …), text, or the
 * "cannot preview" state. Backs `FilePreview` from `@vetta-org/theme-ui/plugin-ui`.
 */
export function EmbeddedFilePreview({ name, data, className }: FilePreviewProps): JSX.Element {
	const url = useObjectUrl(data);
	const item = useMemo<FilePreviewItem | null>(
		() => (url ? { name, url, size: byteSize(data) } : null),
		[name, url, data],
	);
	return (
		<div className={cn("flex h-full min-h-0 flex-col", className)} data-vetta-embedded-file-preview>
			{item ? (
				<PreviewErrorBoundary resetKey={item}>
					<PreviewBody item={item} />
				</PreviewErrorBoundary>
			) : null}
		</div>
	);
}
