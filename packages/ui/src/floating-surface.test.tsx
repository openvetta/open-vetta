// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, describe, expect, test } from "vitest";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuSub,
	DropdownMenuSubContent,
	DropdownMenuSubTrigger,
	DropdownMenuTrigger,
	type DropdownMenuVariant,
} from "./dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "./popover";
import { FLOATING_SURFACE_CLASS } from "./utils";

(globalThis as typeof globalThis & { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

afterEach(() => {
	document.body.replaceChildren();
});

async function mount(node: React.ReactNode): Promise<void> {
	const app = document.createElement("div");
	document.body.append(app);
	await act(async () => {
		createRoot(app).render(node);
	});
}

/** 弹出面板共用同一套外观：大圆角、无边框、共用投影。调用方不应再覆盖。 */
describe("floating surface", () => {
	test("exposes the shared look as one constant", () => {
		expect(FLOATING_SURFACE_CLASS).toContain("rounded-2xl");
		expect(FLOATING_SURFACE_CLASS).toContain("shadow-[");
		expect(FLOATING_SURFACE_CLASS).not.toMatch(/\bborder\b/);
		// 深色模式靠一圈极淡的描边把面板和页面背景分开。
		expect(FLOATING_SURFACE_CLASS).toContain("dark:ring-1");
	});

	test("PopoverContent uses it without a border", async () => {
		await mount(
			<Popover open>
				<PopoverTrigger>open</PopoverTrigger>
				<PopoverContent>body</PopoverContent>
			</Popover>,
		);
		const el = document.querySelector("[data-slot=popover-content]");
		expect(el?.className).toContain("rounded-2xl");
		expect(el?.className).not.toMatch(/\bborder\b/);
	});

	test("DropdownMenuContent keeps its own compact surface, also without a border", async () => {
		await mount(
			<DropdownMenu open>
				<DropdownMenuTrigger>open</DropdownMenuTrigger>
				<DropdownMenuContent>
					<DropdownMenuItem>item</DropdownMenuItem>
				</DropdownMenuContent>
			</DropdownMenu>,
		);
		const el = document.querySelector("[data-slot=dropdown-menu-content]");
		expect(el?.className).toContain("rounded-xl");
		expect(el?.className).not.toMatch(/\bborder\b/);
	});
});

async function mountMenu(variant?: DropdownMenuVariant, subVariant?: DropdownMenuVariant) {
	await mount(
		<DropdownMenu open>
			<DropdownMenuTrigger>open</DropdownMenuTrigger>
			<DropdownMenuContent variant={variant}>
				<DropdownMenuSub open>
					<DropdownMenuSubTrigger>more</DropdownMenuSubTrigger>
					<DropdownMenuSubContent variant={subVariant}>
						<DropdownMenuItem>nested</DropdownMenuItem>
					</DropdownMenuSubContent>
				</DropdownMenuSub>
			</DropdownMenuContent>
		</DropdownMenu>,
	);
	const look = (slot: string) => document.querySelector<HTMLElement>(`[data-slot=${slot}]`);
	return { menu: look("dropdown-menu-content"), sub: look("dropdown-menu-sub-content") };
}

describe("dropdown menu variant", () => {
	test("is glass by default, and the submenu matches", async () => {
		const { menu, sub } = await mountMenu();
		expect(menu?.dataset.variant).toBe("glass");
		expect(menu?.className).toContain("backdrop-blur");
		expect(sub?.dataset.variant).toBe("glass");
	});

	test("flat draws no glass, and the submenu follows its parent", async () => {
		const { menu, sub } = await mountMenu("flat");
		for (const el of [menu, sub]) {
			expect(el?.dataset.variant).toBe("flat");
			expect(el?.className).not.toContain("backdrop-blur");
			expect(el?.className).not.toContain("inset");
		}
	});

	test("a submenu can pick its own variant", async () => {
		const { menu, sub } = await mountMenu("flat", "glass");
		expect(menu?.dataset.variant).toBe("flat");
		expect(sub?.dataset.variant).toBe("glass");
	});
});
