// @vitest-environment jsdom
/** 积雪与冰霜只属于冬季装饰件；命令区接在卡片顶边上时积雪让位。 */
import type { OrnamentId } from "@shared/theme/ornament";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { WinterComposerDecor } from "./WinterComposerDecor";

const useHeroOrnament = vi.hoisted(() => vi.fn());

vi.mock("@shared/hooks/useHeroOrnament", () => ({ useHeroOrnament }));

function renderDecor(id: OrnamentId, topConnected = false): void {
	useHeroOrnament.mockReturnValue({ ornament: { kind: "builtin", id } });
	render(<WinterComposerDecor topConnected={topConnected} />);
}

beforeEach(() => {
	useHeroOrnament.mockReset();
});

describe("WinterComposerDecor", () => {
	it("选中冬季 Vivi 时画出积雪和冰霜，且不拦截输入框的点击", () => {
		renderDecor("vivi-winter");

		expect(screen.getByTestId("winter-snow")).toBeTruthy();
		expect(screen.getByTestId("winter-composer-decor").className).toContain("pointer-events-none");
	});

	it.each(["none", "vivi", "mario"] satisfies readonly OrnamentId[])("选中 %s 时什么都不画", (id) => {
		renderDecor(id);

		expect(screen.queryByTestId("winter-composer-decor")).toBeNull();
	});

	it("命令区展开时收起积雪，保留冰霜", () => {
		renderDecor("vivi-winter", true);

		expect(screen.queryByTestId("winter-snow")).toBeNull();
		expect(screen.getByTestId("winter-composer-decor")).toBeTruthy();
	});
});
