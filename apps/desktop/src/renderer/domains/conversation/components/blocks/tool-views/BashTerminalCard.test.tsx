// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import type { ComponentProps } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({
		t: (key: string, values?: Record<string, unknown>) =>
			values ? `${key}(${Object.values(values).join(",")})` : key,
	}),
}));

import { BashTerminalCard } from "./BashTerminalCard";

afterEach(cleanup);

function card(overrides: Partial<ComponentProps<typeof BashTerminalCard>> = {}): JSX.Element {
	return (
		<BashTerminalCard
			command="bun test"
			result={undefined}
			status="success"
			isError={false}
			startedAt={undefined}
			durationMs={undefined}
			phases={undefined}
			{...overrides}
		/>
	);
}

describe("bash terminal card", () => {
	it("reports a background task's progress in the interface language", () => {
		const { rerender } = render(card({ backgroundTask: { id: "b1", status: "running", tail: "listening" } }));
		expect(screen.getByText("listening")).toBeTruthy();
		expect(screen.getByText("bashTerminalCard.backgroundRunning(b1)")).toBeTruthy();

		rerender(card({ backgroundTask: { id: "b1", status: "completed", exitCode: 0 } }));
		expect(screen.getByText("bashTerminalCard.backgroundCompleted(b1) (exit 0)")).toBeTruthy();

		rerender(card({ backgroundTask: { id: "b1", status: "killed" } }));
		expect(screen.getByText("bashTerminalCard.backgroundKilled(b1)")).toBeTruthy();

		rerender(card({ backgroundTask: { id: "b1", status: "failed", exitCode: 2 } }));
		expect(screen.getByText("bashTerminalCard.backgroundFailed(b1) (exit 2)")).toBeTruthy();
	});
});
