// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../../../shared/i18n/locales/en/swarm.json";
import { SwarmGuideRow } from "./SwarmGuideRow";

const i18n = i18next.createInstance();
let opened: string[] = [];

beforeAll(async () => {
	await i18n.use(initReactI18next).init({ lng: "en", ns: ["swarm"], defaultNS: "swarm", resources: { en: { swarm: en } } });
});
beforeEach(() => {
	opened = [];
	vi.stubGlobal(
		"ResizeObserver",
		class {
			observe(): void {}
			unobserve(): void {}
			disconnect(): void {}
		},
	);
	Object.assign(window, { vetta: { shell: { openExternal: async (url: string) => void opened.push(url) } } });
});
afterEach(() => {
	cleanup();
	vi.unstubAllGlobals();
});

async function openGuide() {
	const user = userEvent.setup();
	render(
		<I18nextProvider i18n={i18n}>
			<SwarmGuideRow />
		</I18nextProvider>,
	);
	await user.click(screen.getByRole("button", { name: en.guide.title }));
	return user;
}

describe("swarm guide stage", () => {
	it("walks through every step with Next, then closes", async () => {
		const user = await openGuide();
		for (const step of ["plan", "work", "merge", "report", "fit"] as const) {
			expect(screen.getByText(en.guide.steps[step].body)).toBeTruthy();
			await user.click(screen.getByRole("button", { name: step === "fit" ? en.guide.done : en.guide.next }));
		}
		expect(screen.queryByRole("dialog")).toBeNull();
	});

	it("moves a worker's files into the project when merged, and takes them out again on undo", async () => {
		const user = await openGuide();
		await user.click(screen.getByRole("button", { name: new RegExp(en.guide.steps.merge.title) }));
		const project = within(screen.getByRole("region", { name: en.guide.merge.project }));
		expect(project.queryByText("booking.html")).toBeNull();
		await user.click(screen.getByRole("button", { name: "Merge @page's changes" }));
		expect(project.getByText("booking.html")).toBeTruthy();
		expect(project.queryByText("email.js")).toBeNull();
		await user.click(screen.getByRole("button", { name: "Undo @page's changes" }));
		expect(project.queryByText("booking.html")).toBeNull();
	});

	it("tells what a worker is doing when its bee is clicked", async () => {
		const user = await openGuide();
		await user.click(screen.getByRole("button", { name: new RegExp(en.guide.steps.work.title) }));
		expect(screen.queryByText(en.guide.tasks.page)).toBeNull();
		await user.click(screen.getByRole("button", { name: /^@?page\b/ }));
		expect(screen.getByText(en.guide.tasks.page)).toBeTruthy();
	});

	it("says whether an example task suits a swarm", async () => {
		const user = await openGuide();
		await user.click(screen.getByRole("button", { name: new RegExp(en.guide.steps.fit.title) }));
		await user.click(screen.getByRole("button", { name: en.guide.fit.typo.task }));
		expect(screen.getByText(en.guide.fit.single)).toBeTruthy();
		await user.click(screen.getByRole("button", { name: en.guide.fit.compare.task }));
		expect(screen.getByText(en.guide.fit.swarm)).toBeTruthy();
	});

	it("links to the swarm page of the docs site", async () => {
		const user = await openGuide();
		await user.click(screen.getByRole("button", { name: en.guide.docs }));
		expect(opened).toEqual(["https://docs.openvetta.com/product/swarm/"]);
	});
});
