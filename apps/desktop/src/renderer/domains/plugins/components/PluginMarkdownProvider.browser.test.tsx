// @vitest-environment jsdom

import { cleanup, render, screen } from "@testing-library/react";
import { Markdown } from "@vetta-org/theme-ui/plugin-ui";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PluginMarkdownProvider } from "./PluginMarkdownProvider";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

afterEach(cleanup);

describe("PluginMarkdownProvider", () => {
	it("shows the raw text first, then the host-rendered markdown once the stack has loaded", async () => {
		render(
			<PluginMarkdownProvider>
				<Markdown text={"# Plugin title\n\nbody"} />
			</PluginMarkdownProvider>,
		);

		expect(screen.getByText(/# Plugin title/)).toBeTruthy();
		expect((await screen.findByRole("heading", { name: "Plugin title" })).tagName).toBe("H1");
	});
});
