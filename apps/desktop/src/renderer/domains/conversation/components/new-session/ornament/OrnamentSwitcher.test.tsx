// @vitest-environment jsdom
/** 右键装饰件弹出切换气泡：换上即生效并记住，气泡不关；切到「无」后还能当场换回来。 */
import { heroOrnamentAtom } from "@shared/store/atoms";
import { ORNAMENT_STORAGE_KEY, type OrnamentId } from "@shared/theme/ornament";
import { fireEvent, render, screen } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HeroOrnamentSlot } from "./HeroOrnamentSlot";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

let slotWidth: number;

function renderSlot(id: OrnamentId): void {
	const store = createStore();
	store.set(heroOrnamentAtom, id);
	render(
		<Provider store={store}>
			<HeroOrnamentSlot autoplay={false} mounted />
		</Provider>,
	);
}

const option = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
	slotWidth = 672;
	window.localStorage.clear();
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
	vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
		() => ({ width: slotWidth, height: 80, top: 0, left: 0, right: slotWidth, bottom: 80, x: 0, y: 0 }) as DOMRect,
	);
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("右键切换装饰件", () => {
	it("右键弹出气泡，点一项立即换上并记住，气泡保持打开", () => {
		renderSlot("vivi");
		expect(screen.queryByRole("group")).toBeNull();

		fireEvent.contextMenu(screen.getByTestId("ornament-hit-area"));
		expect(option("ornamentViviTitle").getAttribute("aria-pressed")).toBe("true");
		// 焦点在气泡里，但不预先落到「无」上。
		expect(document.activeElement?.contains(screen.getByRole("group"))).toBe(true);
		expect(document.activeElement).not.toBe(document.body);
		fireEvent.click(option("ornamentViviWinterTitle"));

		expect(screen.getByTestId("vivi-ornament")).toBeTruthy();
		expect(window.localStorage.getItem(ORNAMENT_STORAGE_KEY)).toBe("vivi-winter");
		expect(option("ornamentViviWinterTitle").getAttribute("aria-pressed")).toBe("true");
	});

	it("经典与冬季同图，只有冬季的预览画出积雪", () => {
		renderSlot("vivi");
		fireEvent.contextMenu(screen.getByTestId("ornament-hit-area"));

		const snow = '[data-testid="winter-vivi-preview"]';
		expect(option("ornamentViviWinterTitle").querySelector(snow)).not.toBeNull();
		expect(option("ornamentViviTitle").querySelector(snow)).toBeNull();
	});

	it("切到「无」后气泡还在，可以当场换回来", () => {
		renderSlot("vivi");
		fireEvent.contextMenu(screen.getByTestId("ornament-hit-area"));

		fireEvent.click(option("ornamentNoneTitle"));
		expect(screen.queryByTestId("vivi-ornament")).toBeNull();
		expect(screen.queryByTestId("ornament-hit-area")).toBeNull();

		fireEvent.click(option("ornamentViviTitle"));
		expect(screen.getByTestId("vivi-ornament")).toBeTruthy();
	});

	it("右键马里奥的问号砖块同样弹出气泡", () => {
		renderSlot("mario");

		fireEvent.contextMenu(screen.getByRole("button", { name: "newSession.mario.hit" }));

		expect(option("ornamentMarioTitle").getAttribute("aria-pressed")).toBe("true");
	});

	it("页面窄到装饰件收起时不留命中区", () => {
		slotWidth = 300;
		renderSlot("vivi");

		expect(screen.queryByTestId("ornament-hit-area")).toBeNull();
	});
});
