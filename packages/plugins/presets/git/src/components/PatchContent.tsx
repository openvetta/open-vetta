import type { DiffLineAnnotation, SelectedLineRange } from "@pierre/diffs";
import { PatchDiff, Virtualizer } from "@pierre/diffs/react";
import type { ReactNode } from "react";
import { Component, useMemo } from "react";
import type { FileVersions } from "../git/fileVersions";
import { parseDiff } from "../git/parseDiff";
import { BinaryFilePreview } from "./BinaryFilePreview";
import { DiffView } from "./DiffView";
import { useHostMode } from "./hostTheme";

/**
 * If `@pierre/diffs` fails to render a patch (e.g. highlighter init), fall back
 * to the self-contained {@link DiffView} so the pane stays usable.
 */
class DiffErrorBoundary extends Component<{ patch: string; children: ReactNode }, { failed: boolean }> {
	state = { failed: false };

	static getDerivedStateFromError(): { failed: boolean } {
		return { failed: true };
	}

	componentDidUpdate(prev: { patch: string }): void {
		// 切到新 patch 时重置错误态，给富渲染器一次新机会。
		if (prev.patch !== this.props.patch && this.state.failed) this.setState({ failed: false });
	}

	render(): ReactNode {
		if (this.state.failed) return <DiffView patch={this.props.patch} />;
		return this.props.children;
	}
}

/**
 * Shared highlighted diff and fallback for working changes and commit history.
 *
 * `virtualize` renders only the lines near the viewport. A wrapped diff line's
 * height depends on the pane width, so without it every width change (splitter
 * drag, sidebar collapse, window resize) re-flows the whole patch on the main
 * thread — a few thousand lines costs tens of milliseconds per frame and janks
 * the entire window, since plugin panels share the host renderer. Virtualizing
 * keeps that cost proportional to the viewport instead of the patch.
 *
 * It needs a bounded height: the virtualizer element becomes the scroll
 * container, so pass it only where the pane already has a definite height.
 */
export function PatchContent<A = undefined>({
	patch,
	diffStyle = "unified",
	virtualize = false,
	annotations,
	renderAnnotation,
	onCommentRange,
	binaryVersions,
}: {
	patch: string;
	diffStyle?: "unified" | "split";
	virtualize?: boolean;
	/** Rows rendered under specific lines (review comments and their composer). */
	annotations?: DiffLineAnnotation<A>[];
	renderAnnotation?: (annotation: DiffLineAnnotation<A>) => ReactNode;
	/**
	 * Turns on the "+" beside hovered line numbers; dragging along the numbers
	 * first picks a range. Called with the lines the user wants to comment on.
	 */
	onCommentRange?: (range: SelectedLineRange) => void;
	/**
	 * Where the two versions of the file can be read. When git reports the change
	 * as binary, the file itself is previewed instead of the "cannot diff" notice.
	 * Keep the object stable across renders: a new one reloads the preview.
	 */
	binaryVersions?: FileVersions | null;
}): JSX.Element {
	const mode = useHostMode();
	const parsed = useMemo(() => parseDiff(patch), [patch]);
	const commentable = onCommentRange !== undefined;
	const options = useMemo(
		() => ({
			theme: mode === "dark" ? "github-dark-default" : "github-light-default",
			diffStyle,
			overflow: "wrap" as const,
			disableFileHeader: true,
			...(commentable
				? {
						enableGutterUtility: true,
						enableLineSelection: true,
						lineHoverHighlight: "number" as const,
						onGutterUtilityClick: (range: SelectedLineRange) => onCommentRange?.(range),
					}
				: {}),
		}),
		[mode, diffStyle, commentable, onCommentRange],
	);

	// diff 区用 --background、文件列用 --muted：两块区域靠表面色分层，而不是靠一条竖线。
	// 保留 +/- 行的增删着色。-override 变量是库提供的覆盖入口。
	const diffCssVars = {
		"--diffs-bg": "var(--background)",
		"--diffs-bg-context-override": "var(--background)",
		"--diffs-bg-context-gutter-override": "var(--background)",
		"--diffs-bg-buffer-override": "var(--background)",
		"--diffs-bg-separator-override": "var(--background)",
	} as React.CSSProperties;

	if (parsed.binary && binaryVersions) return <BinaryFilePreview versions={binaryVersions} />;
	if (parsed.binary || parsed.lines.length === 0) return <DiffView patch={patch} />;
	const diff = (
		<PatchDiff<A>
			patch={patch}
			options={options}
			style={diffCssVars}
			lineAnnotations={annotations}
			renderAnnotation={renderAnnotation}
			disableWorkerPool
		/>
	);
	return (
		<DiffErrorBoundary patch={patch}>
			{virtualize ? <Virtualizer className="h-full overflow-auto">{diff}</Virtualizer> : diff}
		</DiffErrorBoundary>
	);
}
