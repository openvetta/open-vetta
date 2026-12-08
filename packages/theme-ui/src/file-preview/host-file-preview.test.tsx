// @vitest-environment jsdom

import { act } from "react";
import type { ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { FilePreview as PluginFilePreview } from "../plugin-ui";
import { FilePreview, HostFilePreviewProvider } from "./host-file-preview";
import type { FilePreviewProps } from "./host-file-preview";
import { HostFilePreviewProvider as IndexProvider } from "./index";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const mounted: Root[] = [];

function render(node: ReactElement): HTMLElement {
	const host = document.createElement("div");
	document.body.append(host);
	const root = createRoot(host);
	mounted.push(root);
	act(() => root.render(node));
	return host;
}

afterEach(() => {
	for (const root of mounted.splice(0)) act(() => root.unmount());
	document.body.replaceChildren();
});

describe("FilePreview", () => {
	it("renders through the host's previewer and forwards every prop", () => {
		const seen: FilePreviewProps[] = [];
		const data = new Uint8Array([1, 2, 3]);
		const renderer = (props: FilePreviewProps) => {
			seen.push(props);
			return <p data-testid="host">{props.name}</p>;
		};

		const host = render(
			<HostFilePreviewProvider renderer={renderer}>
				<FilePreview name="report.docx" data={data} className="h-full" />
			</HostFilePreviewProvider>,
		);

		expect(host.querySelector("[data-testid=host]")?.textContent).toBe("report.docx");
		expect(seen.at(-1)).toEqual({ name: "report.docx", data, className: "h-full" });
	});

	it("falls back to the file name, keeping className, when no host previewer is provided", () => {
		const host = render(<FilePreview name="report.docx" data={new Uint8Array()} className="extra" />);

		const block = host.firstElementChild as HTMLElement;
		expect(block.textContent).toBe("report.docx");
		expect(block.className).toContain("extra");
	});

	it("is the same component a plugin imports from plugin-ui, so the host provider reaches it", () => {
		const host = render(
			<IndexProvider renderer={({ name }) => <p data-testid="host">{name}</p>}>
				<PluginFilePreview name="from-plugin.pdf" data={new Uint8Array()} />
			</IndexProvider>,
		);

		expect(host.querySelector("[data-testid=host]")?.textContent).toBe("from-plugin.pdf");
	});
});
