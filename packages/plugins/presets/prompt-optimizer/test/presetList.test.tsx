// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type JSX, useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PresetList } from "../src/PresetList";
import type { OptimizePreset } from "../src/settings";

vi.mock("@vetta-org/plugin-sdk", async (importOriginal) => ({
	...(await importOriginal<typeof import("@vetta-org/plugin-sdk")>()),
	useTranslation: () => ({ t: (key: string) => key, locale: "en" }),
}));

afterEach(cleanup);

let saved: OptimizePreset[] = [];
function Harness({ initial }: { readonly initial: OptimizePreset[] }): JSX.Element {
	const [presets, setPresets] = useState(initial);
	return (
		<PresetList
			presets={presets}
			onChange={(next) => {
				saved = next;
				setPresets(next);
			}}
		/>
	);
}

describe("preset list in settings", () => {
	it("adds a row with the cursor in its name, edits in place, and removes a row", async () => {
		render(<Harness initial={[{ id: "clear", name: "Clearer", instruction: "Smooth the wording" }]} />);

		await userEvent.click(screen.getByRole("button", { name: "settings.addPreset" }));
		const names = screen.getAllByRole("textbox", { name: "settings.presetName" });
		expect(names).toHaveLength(2);
		expect(document.activeElement).toBe(names[1]);

		await userEvent.keyboard("Formal");
		await userEvent.type(screen.getAllByRole("textbox", { name: "settings.presetInstruction" })[1], "Use a formal tone");
		expect(saved.map(({ name, instruction }) => [name, instruction])).toEqual([
			["Clearer", "Smooth the wording"],
			["Formal", "Use a formal tone"],
		]);

		await userEvent.click(screen.getAllByRole("button", { name: "settings.removePreset" })[0]);
		expect(saved.map((preset) => preset.name)).toEqual(["Formal"]);
	});
});
