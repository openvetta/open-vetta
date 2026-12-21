/**
 * @vitest-environment jsdom
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@vetta-org/theme-sdk", () => ({
	useThemeComponent: (_slot: string, fallback: unknown) => fallback,
}));
vi.mock("../hooks/useFilePreviewDialogModel", () => ({
	useFilePreviewDialogModel: () => ({}),
}));
vi.mock("./FilePreviewDialogView", () => ({
	FilePreviewDialogView: () => <div data-testid="file-preview-dialog" />,
}));

import { FilePreviewDialog } from "./FilePreviewDialog";

afterEach(cleanup);

describe("FilePreviewDialog", () => {
	it("renders through a body portal so it stays above stage dialogs", () => {
		const { container } = render(
			<div data-testid="app-root">
				<FilePreviewDialog />
			</div>,
		);
		expect(container.querySelector('[data-testid="file-preview-dialog"]')).toBeNull();
		expect(document.body.querySelector('[data-testid="file-preview-dialog"]')).not.toBeNull();
	});
});
