// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useSessionDropZoneModel } from "./useSessionDropZoneModel";

const inserted = vi.hoisted(() => vi.fn());
vi.mock("../components/input-bar/editor/inputEditorHandle", () => ({
	insertFileToken: inserted,
	insertImageToken: vi.fn(),
}));
vi.mock("../components/input-bar/editor/persistImages", () => ({ persistImageFiles: vi.fn() }));
vi.mock("@shared/lib/app-monitor-events", () => ({ recordInputFilesAdded: vi.fn() }));
vi.mock("react-i18next", async (importOriginal) => ({
	...(await importOriginal<typeof import("react-i18next")>()),
	useTranslation: () => ({ t: (key: string) => key }),
}));

function Zone(): JSX.Element {
	const { dragKind, onDragEnter, onDrop } = useSessionDropZoneModel("/project");
	return (
		<div data-testid="zone" onDragEnter={onDragEnter} onDrop={onDrop}>
			{dragKind ?? "idle"}
		</div>
	);
}

afterEach(cleanup);

it("拖入的插件包不当成附件，其余文件照常引用，高亮正常收起", async () => {
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: { fs: { pathForFile: (file: File) => `/Downloads/${file.name}` } },
	});
	render(<Zone />);
	const zone = screen.getByTestId("zone");
	const files = ["demo.vettapkg", "notes.txt"].map((name) => new File(["x"], name));
	fireEvent.dragEnter(zone, { dataTransfer: { types: ["Files"] } });
	expect(zone.textContent).toBe("files");

	fireEvent.drop(zone, { dataTransfer: { types: ["Files"], items: [], files } });

	expect(zone.textContent).toBe("idle");
	await waitFor(() => expect(inserted).toHaveBeenCalled());
	expect(inserted.mock.calls).toEqual([["/Downloads/notes.txt", false]]);
});
