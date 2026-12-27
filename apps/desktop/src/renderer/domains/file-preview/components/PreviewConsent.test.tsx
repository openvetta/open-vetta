/**
 * @vitest-environment jsdom
 */
import type { DesktopApi } from "@preload/api";
import type { FilePreviewItem } from "@vetta-org/theme-ui/file-preview";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createStore, Provider } from "jotai";
import { useState } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));

import { FilePreviewDialogView } from "./FilePreviewDialogView";

const ALLOW = "previewConsent.allow";
const image: FilePreviewItem = { name: "shot.png", path: "E:\\swarm\\shot.png" };
const secondImage: FilePreviewItem = { name: "after.png", path: "E:\\swarm\\after.png" };
const markdown: FilePreviewItem = { name: "notes.md", path: "E:\\swarm\\notes.md" };

/** 主进程的替身：同意之前，一切读取都像真实主进程那样被拒绝。 */
function installHost(answer: () => Promise<boolean>, initiallyAllowed = false) {
	let allowed = initiallyAllowed;
	const readFile = async (path: string) => {
		if (!allowed) throw new Error("Path is outside any previewable directory");
		return path.endsWith(".png")
			? { content: "aW1hZ2U=", encoding: "base64" as const }
			: { content: "report body", encoding: "utf8" as const };
	};
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			fs: {
				readFile,
				needsPreviewConsent: async () => !allowed,
				requestPreviewConsent: async () => {
					allowed = await answer();
					return allowed;
				},
				watchDir: async () => undefined,
				unwatchDir: async () => undefined,
				onDirChanged: () => () => undefined,
			},
		} as unknown as DesktopApi,
	});
}

function Preview({ items }: { items: FilePreviewItem[] }) {
	const [open, setOpen] = useState(true);
	if (!open) return <p>preview closed</p>;
	return (
			<FilePreviewDialogView
				context={{ items, index: 0 }}
				isImageGroup={items.length > 1}
				item={items[0] ?? null}
				labels={{ close: "close", download: "download", showInFolder: "show in folder" }}
				onClose={() => setOpen(false)}
				onDownload={() => {}}
				onGoNext={() => {}}
				onGoPrev={() => {}}
				onSelectIndex={() => {}}
				onShowInFolder={() => {}}
			/>
	);
}

function openPreview(items: FilePreviewItem[]) {
	return render(
		<Provider store={createStore()}>
			<Preview items={items} />
		</Provider>,
	);
}

afterEach(cleanup);

describe("previewing a file outside every project", () => {
	it("explains why the image is closed and shows it, with its thumbnails, after the user allows it", async () => {
		installHost(async () => true);
		openPreview([image, secondImage]);

		const allow = await screen.findByRole("button", { name: ALLOW });
		expect(screen.getByText("previewConsent.title")).toBeTruthy();
		expect(screen.getByText(image.path as string)).toBeTruthy();
		await userEvent.click(allow);

		await waitFor(() => expect(screen.getAllByRole("img", { name: "shot.png" })).toHaveLength(2));
		expect(screen.getByRole("img", { name: "after.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: ALLOW })).toBeNull();
		expect(screen.queryByText("preview closed")).toBeNull();
	});

	it("shows a document after the user allows it", async () => {
		installHost(async () => true);
		openPreview([markdown]);

		await userEvent.click(await screen.findByRole("button", { name: ALLOW }));

		expect(await screen.findByText("report body")).toBeTruthy();
	});

	it("keeps the choice available after the user declines", async () => {
		installHost(async () => false);
		openPreview([image]);

		await userEvent.click(await screen.findByRole("button", { name: ALLOW }));

		await waitFor(() => expect((screen.getByRole("button", { name: ALLOW }) as HTMLButtonElement).disabled).toBe(false));
		expect(screen.queryByRole("img")).toBeNull();
	});

	it("says so when the file no longer exists", async () => {
		installHost(async () => {
			throw new Error("ENOENT");
		});
		openPreview([image]);

		await userEvent.click(await screen.findByRole("button", { name: ALLOW }));

		expect((await screen.findByRole("alert")).textContent).toBe("previewConsent.error");
	});

	it("opens files already in range without asking", async () => {
		installHost(async () => false, true);
		openPreview([image]);

		expect(await screen.findByRole("img", { name: "shot.png" })).toBeTruthy();
		expect(screen.queryByRole("button", { name: ALLOW })).toBeNull();
	});
});
