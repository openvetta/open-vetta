import { useTranslation } from "@vetta-org/plugin-sdk";
import { Button } from "@vetta-org/ui";
import { useCallback, useEffect, useMemo, useState } from "react";
import { commitFileVersions } from "../../git/fileVersions";
import { commitFileDiff, commitFiles } from "../../git/log";
import { parseNameStatus } from "../../git/parseLog";
import type { ChangeEntry, CommitNode } from "../../git/types";
import { DiffSection } from "../DiffSection";
import { DiffStack } from "../DiffStack";
import { GitFileTree } from "../GitFileTree";
import { GitFlatList } from "../GitFlatList";
import { ChevronIcon, ListViewIcon, TreeViewIcon } from "../icons";
import type { DiffStyle } from "../useDiffStyle";
import { useDiffStyle } from "../useDiffStyle";
import { usePatch } from "../usePatch";
import { CommitBar, CommitMessage } from "./CommitMeta";

type ViewMode = "tree" | "flat";
const VIEW_MODE_KEY = "vetta-git-commit-view-mode";

/** One file at a commit (vs its first parent). */
function CommitFileDiff({
	root,
	hash,
	entry,
	active,
	near,
	diffStyle,
	onToggleDiffStyle,
}: {
	root: string;
	hash: string;
	entry: ChangeEntry;
	active: boolean;
	near: boolean;
	diffStyle: DiffStyle;
	onToggleDiffStyle: () => void;
}): JSX.Element {
	const load = useCallback(() => commitFileDiff(root, hash, entry), [root, hash, entry]);
	const state = usePatch(load, active || near);
	const binaryVersions = useMemo(() => commitFileVersions(root, hash, entry), [root, hash, entry]);
	return (
		<DiffSection
			path={entry.path}
			origPath={entry.origPath}
			active={active}
			state={state}
			diffStyle={diffStyle}
			onToggleDiffStyle={onToggleDiffStyle}
			binaryVersions={binaryVersions}
		/>
	);
}

/** A picked commit: its message, then every file it changed, in one scroll area. */
export function CommitDetailPane({
	root,
	node,
	filesOpen = false,
	onFilesOpenChange,
	onClose,
}: {
	root: string;
	node: CommitNode;
	/** Whether the file index under the message is unfolded; kept by the caller across commits. */
	filesOpen?: boolean;
	onFilesOpenChange?: (open: boolean) => void;
	onClose: () => void;
}): JSX.Element {
	const { t } = useTranslation();
	const [files, setFiles] = useState<ChangeEntry[] | null>(null);
	const [error, setError] = useState<string | null>(null);
	const [activePath, setActivePath] = useState<string | null>(null);
	const [focusToken, setFocusToken] = useState(0);
	const [diffStyle, toggleDiffStyle] = useDiffStyle();
	const [viewMode, setViewMode] = useState<ViewMode>(() => {
		try {
			return localStorage.getItem(VIEW_MODE_KEY) === "tree" ? "tree" : "flat";
		} catch {
			return "flat";
		}
	});

	// 目录里点文件是跳到它的 diff，多选没有意义：选中集固定成当前这一个。
	const selectedPaths = useMemo(() => (activePath ? [activePath] : []), [activePath]);
	const handleSelection = useCallback((_paths: string[], added: string | null) => {
		if (!added) return;
		setActivePath(added);
		setFocusToken((n) => n + 1);
	}, []);

	const toggleView = useCallback(() => {
		const next: ViewMode = viewMode === "tree" ? "flat" : "tree";
		setViewMode(next);
		try {
			localStorage.setItem(VIEW_MODE_KEY, next);
		} catch {}
	}, [viewMode]);

	useEffect(() => {
		let alive = true;
		setFiles(null);
		setError(null);
		setActivePath(null);
		commitFiles(root, node.hash)
			.then((raw) => {
				if (!alive) return;
				// 与文件目录同一个顺序，滚动时高亮才会逐行往下走。
				const parsed = parseNameStatus(raw).sort((a, b) => a.path.localeCompare(b.path));
				setFiles(parsed);
				setActivePath(parsed[0]?.path ?? null);
			})
			.catch((err: unknown) => {
				if (alive) setError(err instanceof Error ? err.message : String(err));
			});
		return () => {
			alive = false;
		};
	}, [root, node.hash]);

	const items = useMemo(() => (files ?? []).map((entry) => ({ key: entry.path, entry })), [files]);

	const header = (
		<>
			<CommitMessage node={node} />
			{error ? (
				<div className="px-4 py-3 text-[12px] text-destructive">{error}</div>
			) : files === null ? (
				<div className="px-4 py-3 text-[12px] text-muted-foreground">{t("state.loading")}</div>
			) : files.length === 0 ? (
				<div className="px-4 py-3 text-[12px] text-muted-foreground">{t("commit.noFiles")}</div>
			) : (
				// 只改了一个文件时，下面就是它，不需要目录。
				files.length > 1 && (
					<div className="border-b border-border">
						<div className="flex h-9 items-center justify-between pl-2 pr-2">
							<Button
								type="button"
								variant="ghost"
								size="xs"
								aria-expanded={filesOpen}
								onClick={() => onFilesOpenChange?.(!filesOpen)}
								className="gap-1.5 text-[12px] font-normal text-muted-foreground"
							>
								{t("list.files", { count: files.length })}
								<ChevronIcon className={`h-3 w-3 transition-transform ${filesOpen ? "" : "-rotate-90"}`} />
							</Button>
							{filesOpen && (
								<Button
									type="button"
									variant="ghost"
									size="icon-xs"
									onClick={toggleView}
									title={viewMode === "tree" ? t("view.switchToFlat") : t("view.switchToTree")}
								>
									{viewMode === "tree" ? <ListViewIcon className="h-3.5 w-3.5" /> : <TreeViewIcon className="h-3.5 w-3.5" />}
								</Button>
							)}
						</div>
						{filesOpen && (
							// The virtual tree needs a definite viewport height; max-height alone collapses its host.
							<div className="flex flex-col overflow-hidden" style={{ height: 192 }}>
								{viewMode === "tree" ? (
									<GitFileTree entries={files} selectedPaths={selectedPaths} onSelectionChange={handleSelection} />
								) : (
									<GitFlatList entries={files} selectedPaths={selectedPaths} activePath={activePath} onSelectionChange={handleSelection} />
								)}
							</div>
						)}
					</div>
				)
			)}
		</>
	);

	return (
		<div className="flex min-h-0 min-w-0 flex-1 flex-col">
			<CommitBar node={node} onClose={onClose} />
			<DiffStack
				items={items}
				activeKey={activePath}
				focusToken={focusToken}
				onActiveChange={setActivePath}
				header={header}
				renderItem={({ entry }, state) => (
					<CommitFileDiff
						root={root}
						hash={node.hash}
						entry={entry}
						{...state}
						diffStyle={diffStyle}
						onToggleDiffStyle={toggleDiffStyle}
					/>
				)}
			/>
		</div>
	);
}
