import { createContext, memo, useContext, useEffect, useState } from "react";
import type { CSSProperties, JSX } from "react";
import { useMarkdownHost } from "./host";
import type { MarkdownLabels } from "./rich-labels";
import { defaultRichContentLabels } from "./rich-labels";
import { useRichVisibility } from "./use-rich-visibility";

/** True below a link, where a click must follow the link instead of enlarging the image. */
export const InsideDocumentLink = createContext(false);

function cssLength(value: string | number | undefined): string | undefined {
	const match = /^\s*(\d+(?:\.\d+)?)\s*(%|px)?\s*$/i.exec(String(value ?? ""));
	return match ? `${match[1]}${match[2] === "%" ? "%" : "px"}` : undefined;
}

/** Same meaning as the HTML attributes, but the image keeps its ratio when it has to shrink. */
export function documentImageSize(width?: string | number, height?: string | number): CSSProperties {
	const cssWidth = cssLength(width);
	const cssHeight = cssLength(height);
	if (!cssWidth) return cssHeight ? { height: cssHeight } : {};
	if (!cssHeight || cssWidth.endsWith("%") || cssHeight.endsWith("%")) return { width: cssWidth };
	return { width: cssWidth, aspectRatio: `${Number.parseFloat(cssWidth)} / ${Number.parseFloat(cssHeight)}` };
}

/**
 * An image inside a document: it flows with the text, so a row of badges stays a row.
 * Actions live in the viewer that opens on click rather than under every image.
 */
export const DocumentImage = memo(function DocumentImage({
	src = "",
	alt = "",
	title,
	width,
	height,
	labels,
}: {
	src?: string;
	alt?: string;
	title?: string;
	width?: string | number;
	height?: string | number;
	labels: MarkdownLabels;
}): JSX.Element {
	const host = useMarkdownHost();
	const insideLink = useContext(InsideDocumentLink);
	const rich = labels.rich ?? defaultRichContentLabels;
	const { ref, active } = useRichVisibility();
	const [result, setResult] = useState<{ source: string; url: string | null }>();
	useEffect(() => {
		if (!active || !src || result?.source === src) return;
		let cancelled = false;
		const request = host ? host.resolveImage(src) : Promise.resolve(src);
		void request.then(
			(url) => !cancelled && setResult({ source: src, url }),
			() => !cancelled && setResult({ source: src, url: null }),
		);
		return () => {
			cancelled = true;
		};
	}, [active, host, src, result?.source]);

	const current = result?.source === src ? result : undefined;
	const url = current?.url;
	const failed = !src || current?.url === null;
	const size = documentImageSize(width, height);
	const enlargeable = host !== undefined && !insideLink;
	const image = url ? (
		<img
			src={url}
			alt={alt}
			title={title}
			decoding="async"
			referrerPolicy="no-referrer"
			className="inline-block max-w-full align-middle"
			// Inside the button a percentage would refer to the button, which already has that width.
			style={enlargeable && size.width ? { ...size, width: "100%" } : size}
			onError={() => setResult({ source: src, url: null })}
		/>
	) : null;

	return (
		<span ref={ref}>
			{failed ? (
				<span role="status" title={rich.imageFailed ?? rich.failed} className="text-muted-foreground">
					{alt || (rich.imageFailed ?? rich.failed)}
				</span>
			) : !image || !url ? (
				<span aria-busy="true" className="text-muted-foreground">
					{alt}
				</span>
			) : enlargeable ? (
				<button
					type="button"
					aria-label={`${rich.enlarge ?? "Enlarge"} ${alt}`.trim()}
					className="inline-block max-w-full align-middle"
					style={size.width ? { width: size.width } : undefined}
					onClick={() => host.openImage(url, alt)}
				>
					{image}
				</button>
			) : (
				image
			)}
		</span>
	);
});
