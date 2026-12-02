import { SETUP_WIZARD_STORAGE_KEY } from "../src/renderer/shared/setup-wizard/storage";
import en from "../src/shared/i18n/locales/en/common.json" with { type: "json" };
import zh from "../src/shared/i18n/locales/zh/common.json" with { type: "json" };

const packaged = process.env.VETTA_E2E_PACKAGED === "1";
const UPDATE_TIMEOUT_MS = 60_000;

async function focusMainRenderer(): Promise<void> {
	await browser.waitUntil(
		async () => {
			for (const handle of await browser.getWindowHandles()) {
				await browser.switchToWindow(handle);
				if ((await browser.getUrl()).includes("index.html")) return true;
			}
			return false;
		},
		{
			timeout: UPDATE_TIMEOUT_MS,
			timeoutMsg: "Main renderer window was not available before updater E2E",
		},
	);
}

async function waitForUpdaterPhase(
	element: WebdriverIO.Element,
	phase: "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "error",
): Promise<void> {
	await browser.waitUntil(async () => (await element.getAttribute("data-updater-phase")) === phase, {
		timeout: UPDATE_TIMEOUT_MS,
		timeoutMsg: `Updater UI did not reach the ${phase} phase`,
	});
}

describe("Vetta Desktop packaged updater", () => {
	(packaged ? it : it.skip)("checks the configured update feed through the settings UI", async () => {
		await browser.waitUntil(
			async () => {
				const ready = await browser.execute(() => document.readyState);
				return ready === "complete" || ready === "interactive";
			},
			{ timeout: UPDATE_TIMEOUT_MS, timeoutMsg: "Renderer was not ready before updater E2E" },
		);

		const currentVersion = await browser.electron.execute((electron) => electron.app.getVersion());
		expect(currentVersion).toMatch(/^\d+\.\d+\.\d+$/);

		await focusMainRenderer();
		// Exercise an existing installation with first-run setup already completed.
		await browser.execute((setupKey) => {
			localStorage.setItem(setupKey, "1");
			window.location.hash = "/settings/general";
		}, SETUP_WIZARD_STORAGE_KEY);
		await browser.refresh();
		const checkButton = await $('[data-testid="updater-check"]').getElement();
		await checkButton.waitForDisplayed({ timeout: UPDATE_TIMEOUT_MS });

		// The startup check can still own the button when settings first opens.
		await checkButton.waitForEnabled({ timeout: UPDATE_TIMEOUT_MS });
		await checkButton.click();
		await waitForUpdaterPhase(checkButton, "checking");

		if (process.platform === "linux") {
			await waitForUpdaterPhase(checkButton, "available");
			const dialog = await $('[role="dialog"][aria-modal="true"]');
			await dialog.waitForDisplayed({ timeout: UPDATE_TIMEOUT_MS });
			expect(await dialog.getText()).toContain(currentVersion);

			const language = await $("html").getAttribute("lang");
			const labels = language?.startsWith("zh") ? zh : en;
			await dialog.$(`button=${labels.updateDialog.updateNow}`).click();
			await waitForUpdaterPhase(checkButton, "ready");
		} else {
			await waitForUpdaterPhase(checkButton, "idle");
		}

		expect(await $("body").getText()).toContain(currentVersion);
	});
});
