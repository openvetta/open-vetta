// @vitest-environment jsdom

import { act } from "react";
import type { ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it } from "vitest";
import { Markdown as PluginMarkdown } from "../plugin-ui";
import { HostMarkdownProvider } from "./index";
import { Markdown } from "./host-markdown";
import type { MarkdownProps } from "./host-markdown";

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

describe("Markdown", () => {
	it("renders through the host's renderer and forwards every prop", () => {
		const seen: MarkdownProps[] = [];
		const renderer = (props: MarkdownProps) => {
			seen.push(props);
			return <h1 data-testid="rendered">{props.text}</h1>;
		};

		const host = render(
			<HostMarkdownProvider renderer={renderer}>
				<Markdown text="# Hi" cwd="/proj" isStreamingTail className="c" />
			</HostMarkdownProvider>,
		);

		expect(host.querySelector("h1")?.textContent).toBe("# Hi");
		expect(seen.at(-1)).toEqual({ text: "# Hi", cwd: "/proj", isStreamingTail: true, className: "c" });
	});

	it("falls back to plain text, keeping className, when no host renderer is provided", () => {
		const host = render(<Markdown text={"**raw**\nline"} className="extra" />);

		const block = host.firstElementChild as HTMLElement;
		expect(block.textContent).toBe("**raw**\nline");
		expect(block.className).toContain("whitespace-pre-wrap");
		expect(block.className).toContain("extra");
	});

	it("is the same component a plugin imports from plugin-ui, so the host provider reaches it", () => {
		const host = render(
			<HostMarkdownProvider renderer={({ text }) => <p data-testid="host">{text}</p>}>
				<PluginMarkdown text="from plugin" />
			</HostMarkdownProvider>,
		);

		expect(host.querySelector("[data-testid=host]")?.textContent).toBe("from plugin");
	});
});
