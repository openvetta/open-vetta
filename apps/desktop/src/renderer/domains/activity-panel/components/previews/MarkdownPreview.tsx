import { useMarkdownHost } from "@shared/hooks/useMarkdownHost";
import { pathDirname } from "@shared/lib/utils";
import { MarkdownPreviewView } from "@vetta-org/theme-ui/activity/markdown-preview";
import { memo } from "react";
import { useMarkdownLabels } from "@shared/hooks/useMarkdownLabels";
import { useMarkdownPreviewModel } from "../../hooks/useMarkdownPreviewModel";

interface MarkdownPreviewProps {
	content: string;
	sourcePath?: string;
}

export const MarkdownPreview = memo(function MarkdownPreview({ content, sourcePath }: MarkdownPreviewProps): JSX.Element {
	const model = useMarkdownPreviewModel(sourcePath);
	const labels = useMarkdownLabels();
	const host = useMarkdownHost(sourcePath ? pathDirname(sourcePath) : null);

	return (
		<MarkdownPreviewView
			documentHtml
			host={host}
			content={content}
			theme={model.theme}
			onOpenExternal={model.onOpenExternal}
			onOpenFile={model.onOpenFile}
			labels={labels}
		/>
	);
});
