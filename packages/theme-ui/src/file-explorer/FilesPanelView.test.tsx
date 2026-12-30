// @vitest-environment jsdom
import { ButtonGroupItem } from "@vetta-org/ui/button-group";
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FILES_TOOLBAR_INSET, FilesPanelView } from "./FilesPanelView";
import { FileTreeView } from "./FileTreeView";

// jsdom has no layout; only replace the virtualizer's viewport measurement boundary.
vi.mock("react-virtuoso", () => ({
	Virtuoso: (props: {
		data: { key: string }[];
		components?: { Footer?: () => ReactNode };
		scrollerRef: (ref: HTMLElement | null) => void;
		itemContent: (index: number, item: { key: string }) => ReactNode;
	}) => {
		const Footer = props.components?.Footer;
		return (
			<div ref={props.scrollerRef} data-testid="scroller">
				{props.data.map((item, index) => (
					<div key={item.key}>{props.itemContent(index, item)}</div>
				))}
				{Footer ? <Footer /> : null}
			</div>
		);
	},
}));

const noop = () => {};
const file = (name: string) => ({ name, path: `/p/${name}`, isDirectory: false, size: 1, modifiedAt: 0 });

describe("FilesPanelView", () => {
	let host: HTMLDivElement;
	let root: Root;
	const refresh = vi.fn();

	beforeEach(() => {
		(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
		refresh.mockClear();
		host = document.createElement("div");
		document.body.append(host);
		root = createRoot(host);
		act(() =>
			root.render(
				<FilesPanelView
					rootDir="/p"
					labels={{ selectProject: "Select", toolbar: "Project files" }}
					refreshButton={<ButtonGroupItem aria-label="Refresh" onClick={refresh} />}
					loadingRoot={false}
					tree={
						<FileTreeView
							bottomInset={FILES_TOOLBAR_INSET}
							rootDir="/p"
							cache={new Map([["/p", [file("a.ts"), file("b.ts")]]])}
							expandedDirs={new Set()}
							loadingDirs={new Set()}
							selectedPaths={new Set()}
							focusedPath={null}
							renamingPath={null}
							creatingEntry={null}
							emptyLabel="Empty"
							createInputLabel="Name"
							onToggleDir={noop}
							onSelectEntry={noop}
							onSelectPaths={noop}
							onBackgroundClick={noop}
							onContextMenu={noop}
							onRootContextMenu={noop}
							onRenameSubmit={noop}
							onRenameCancel={noop}
							onCreateSubmit={noop}
							onCreateCancel={noop}
							onFileMove={noop}
							onExternalDrop={noop}
							onNativeDragStart={noop}
						/>
					}
					contextMenu={null}
					deleteDialog={null}
					transferDialog={null}
					errorToast={null}
				/>,
			),
		);
	});
	afterEach(() => {
		act(() => root.unmount());
		host.remove();
	});

	it("keeps toolbar actions reachable without showing a panel title", () => {
		expect(host.textContent).not.toContain("Project files");
		const toolbar = host.querySelector('[role="group"][aria-label="Project files"]');
		act(() => toolbar?.querySelector<HTMLButtonElement>('[aria-label="Refresh"]')?.click());
		expect(refresh).toHaveBeenCalledOnce();
	});

	it("leaves scrollable space after the last row so the floating toolbar never covers it", () => {
		const scroller = host.querySelector('[data-testid="scroller"]');
		expect(scroller?.children[1]?.textContent).toContain("b.ts");
		const spacer = scroller?.lastElementChild as HTMLElement;
		expect(spacer.textContent).toBe("");
		expect(spacer.style.height).toBe(`${FILES_TOOLBAR_INSET}px`);
	});
});
