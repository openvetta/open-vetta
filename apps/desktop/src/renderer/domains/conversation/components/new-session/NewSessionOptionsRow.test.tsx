// @vitest-environment jsdom
/**
 * 选项行在窄插槽下要把项目选择器整枚让出去：留在行里会先把「切换智能体」截成省略号，
 * 再和右锚的装饰件叠在一起。让出去之后，模式与智能体两枚 chip 必须原样还在。
 */
import { heroOrnamentAtom } from "@shared/store/atoms";
import { render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ORNAMENT_MIN_SLOT_WIDTH } from "./constants";
import { ORNAMENT_SAFE_GAP, VIVI_FOOTPRINT } from "./ornament/ornament-layout";
import { NewSessionOptionsRow } from "./NewSessionOptionsRow";

vi.mock("react-i18next", () => ({
	useTranslation: () => ({ t: (key: string) => key, i18n: { exists: () => true } }),
}));

beforeEach(() => {
	Object.assign(window, {
		vetta: {
			config: { get: async () => ({ defaultAgentMode: "work", projects: [] }), onProjectsChanged: () => () => {} },
			im: { onSessionChanged: () => () => {} },
			session: {
				listSandboxGrants: async () => [],
				getAgentModes: async () => [{ id: "work", label: "Work", description: "", icon: "" }],
				onAgentModeChanged: () => () => {},
				onSessionsChanged: () => () => {},
			},
		},
	});
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

function renderRow(showProjectSelector: boolean, ornamentId: "none" | "vivi" = "none"): void {
	const store = createStore();
	store.set(heroOrnamentAtom, ornamentId);
	render(
		<Provider store={store}>
			<NewSessionOptionsRow
				selection={null}
				options={[]}
				takenNames={[]}
				creatingProject={false}
				onSelectProject={vi.fn()}
				onSelectPendingProject={vi.fn()}
				showProjectSelector={showProjectSelector}
			/>
		</Provider>,
	);
}

describe("NewSessionOptionsRow", () => {
	it("showProjectSelector 为 false 时不渲染项目选择器", async () => {
		renderRow(false);

		expect(await screen.findByRole("button", { name: "agentMode.work" })).toBeDefined();
		expect(screen.queryByRole("button", { name: "newSession.projectSelector.triggerTitle" })).toBeNull();
	});

	it("默认仍把项目选择器留在行里", async () => {
		renderRow(true);

		expect(await screen.findByRole("button", { name: "agentMode.work" })).toBeDefined();
		expect(screen.getByRole("button", { name: "newSession.projectSelector.triggerTitle" })).toBeDefined();
	});

	it("装饰件可见时在行右侧预留避让宽度，chip 不会伸到素材下面", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			() => ({ width: 672, height: 28 }) as DOMRect,
		);

		renderRow(true, "vivi");

		const row = screen.getByTestId("new-session-options-row");
		expect(row.style.paddingRight).toBe(`${VIVI_FOOTPRINT.width + VIVI_FOOTPRINT.rightOffset + ORNAMENT_SAFE_GAP}px`);
	});

	it("没选装饰件时不预留右侧空间", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			() => ({ width: 672, height: 28 }) as DOMRect,
		);

		renderRow(true, "none");

		expect(screen.getByTestId("new-session-options-row").style.paddingRight).toBe("");
	});

	it("插槽窄到装饰件收起时不预留右侧空间", () => {
		vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
			() => ({ width: ORNAMENT_MIN_SLOT_WIDTH - 1, height: 28 }) as DOMRect,
		);

		renderRow(true, "vivi");

		expect(screen.getByTestId("new-session-options-row").style.paddingRight).toBe("");
	});
});
