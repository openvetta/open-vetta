import { describe, expect, it } from "vitest";
import type { SelectedElementPayload } from "../src/canvas/bridge-client";
import {
	buildDesignSelectionLabels,
	createDesignSelectionPromptAttachment,
	DESIGN_SELECTION_PROMPT_ATTACHMENT_ID,
	isCurrentDesignSelectionPromptAttachment,
} from "../src/canvas/selection-prompt-context";
import type { VetdFrameEntry } from "../src/vetd/manifest-types";

const loginFrame: VetdFrameEntry = {
	id: "login",
	title: "登录页",
	file: "frames/login.tsx",
	x: 0,
	y: 0,
	width: 390,
	height: 844,
};

const homeFrame: VetdFrameEntry = {
	id: "home",
	title: "首页",
	file: "frames/home.tsx",
	x: 450,
	y: 0,
	width: 390,
	height: 844,
};

const buttonElement: SelectedElementPayload = {
	tag: "button",
	domPath: "body>div>button",
	classes: "  rounded-lg   bg-primary  px-4  ",
	text: "  立即\n登录  ",
	rect: { x: 20, y: 60, width: 120.4, height: 43.6 },
	source: "frames/login.tsx:42",
};

describe("selection-prompt-context", () => {
	it("returns null when no frame is selected", () => {
		const attachment = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd",
			frames: [],
			element: null,
			label: "",
			labels: [],
		});
		expect(attachment).toBeNull();
	});

	it("builds a lightweight sticky attachment for a selected element", () => {
		const { label, labels } = buildDesignSelectionLabels({
			frames: [loginFrame],
			element: { frameId: "login", payload: buttonElement },
			formatElement: (tag, name) => `${tag} · ${name}`,
			formatFrames: (count) => `${count} 个画框`,
		});
		expect(label).toBe("button · 登录页");
		expect(labels).toEqual(["button · 登录页"]);

		const attachment = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd/",
			frames: [loginFrame],
			element: { frameId: "login", payload: buttonElement },
			label,
			labels,
		});
		expect(attachment).not.toBeNull();
		expect(attachment?.id).toBe(DESIGN_SELECTION_PROMPT_ATTACHMENT_ID);
		expect(attachment?.lifecycle).toBe("sticky");
		expect(attachment?.labels).toEqual(["button · 登录页"]);
		expect(attachment?.instructions?.length).toBeGreaterThan(0);
		expect(attachment?.context).toEqual({
			schema: "vetta.ui-design.canvas-selection",
			version: 1,
			payload: {
				format: "vetta.ui-design.canvas-selection",
				schemaVersion: 1,
				design: {
					document: "/ws/app.vetd",
					sourcesDir: "/ws/app.vetd/",
				},
				selection: {
					frameIds: ["login"],
					frames: [
						{
							id: "login",
							title: "登录页",
							file: "/ws/app.vetd/frames/login.tsx",
							width: 390,
							height: 844,
						},
					],
					element: {
						frameId: "login",
						tag: "button",
						domPath: "body>div>button",
						source: "frames/login.tsx:42",
						classes: "rounded-lg bg-primary px-4",
						text: "立即 登录",
						renderedWidth: 120,
						renderedHeight: 44,
					},
				},
			},
		});
	});

	it("disambiguates duplicate frame titles when multiple frames are selected", () => {
		const duplicateA: VetdFrameEntry = { ...loginFrame, id: "card-a", title: "新画框" };
		const duplicateB: VetdFrameEntry = { ...homeFrame, id: "card-b", title: "新画框" };

		const { label, labels } = buildDesignSelectionLabels({
			frames: [duplicateA, duplicateB, homeFrame],
			element: null,
			formatElement: (tag, name) => `${tag} · ${name}`,
			formatFrames: (count) => `${count} 个画框`,
		});

		expect(label).toBe("3 个画框");
		expect(labels).toEqual(["新画框 (card-a)", "新画框 (card-b)", "首页"]);
	});

	it("truncates oversized element text/classes and omits null source", () => {
		const longElement: SelectedElementPayload = {
			tag: "section",
			domPath: "body>main>section",
			classes: "a".repeat(350),
			text: "字".repeat(250),
			rect: { x: 0, y: 0, width: 390, height: 500 },
			source: null,
		};
		const attachment = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd",
			frames: [loginFrame],
			element: { frameId: "login", payload: longElement },
			label: "section · 登录页",
			labels: ["section · 登录页"],
		});
		const element = attachment?.context?.payload.selection.element;
		expect(element?.source).toBeUndefined();
		expect(element?.text?.length).toBe(200);
		expect(element?.text?.endsWith("…")).toBe(true);
		expect(element?.classes?.length).toBe(300);
		expect(element?.classes?.endsWith("…")).toBe(true);
	});

	it("detects equality and frame/element payload diffs", () => {
		const first = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd",
			frames: [loginFrame],
			element: null,
			label: "登录页",
			labels: ["登录页"],
		});
		const same = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd",
			frames: [loginFrame],
			element: null,
			label: "登录页",
			labels: ["登录页"],
		});
		const resized = createDesignSelectionPromptAttachment({
			vetdPath: "/ws/app.vetd",
			dirPath: "/ws/app.vetd",
			frames: [{ ...loginFrame, width: 412 }],
			element: null,
			label: "登录页",
			labels: ["登录页"],
		});

		expect(first).not.toBeNull();
		expect(same).not.toBeNull();
		expect(resized).not.toBeNull();
		if (!first || !same || !resized) return;
		expect(isCurrentDesignSelectionPromptAttachment(first, same)).toBe(true);
		expect(isCurrentDesignSelectionPromptAttachment(first, resized)).toBe(false);
	});
});
