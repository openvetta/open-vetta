import { useProjectActions } from "@domains/project/hooks/useProjects";
import type { StorageCandidate, StorageScan } from "@preload/api";
import { useModelOptions } from "@shared/components/ModelSelect";
import {
	activeSessionAtom,
	automationSessionLinksAtom,
	confirmDialogAtom,
	defaultConversationCwdAtom,
	openSessionFnRef,
	runningSessionPathsAtom,
} from "@shared/store/atoms";
import { useNavigate } from "@tanstack/react-router";
import { formatFileSize as formatSize } from "@vetta-org/theme-ui/knowledge";
import type { StorageSettingsViewProps } from "@vetta-org/theme-ui/settings";
import { useAtom, useAtomValue, useSetAtom } from "jotai";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { SETTINGS_SECTION } from "../registry";
import { startStorageCleanupChat } from "./startStorageCleanupChat";

const CLEAN_ACTIONS = [
	{ id: "downloads", kinds: ["npm-cache", "pip-cache"] },
	{ id: "interface", kinds: ["app-cache"] },
	{ id: "dependencies", kinds: ["dependencies"] },
] as const satisfies readonly { id: string; kinds: readonly StorageCandidate["kind"][] }[];
type CleanActionId = (typeof CLEAN_ACTIONS)[number]["id"];

const YOURS = ["conversations", "projects", "knowledge"] as const;
const REQUIRED = ["history", "plugins", "runtimes", "app", "other"] as const;

const sumBytes = (items: readonly { bytes: number }[]) => items.reduce((sum, item) => sum + item.bytes, 0);

function manualCandidates(scan: StorageScan | null, id: CleanActionId): StorageCandidate[] {
	const kinds: readonly StorageCandidate["kind"][] = CLEAN_ACTIONS.find((action) => action.id === id)?.kinds ?? [];
	return scan?.candidates.filter((item) => item.tier === "manual" && kinds.includes(item.kind)) ?? [];
}

export function useStorageSettingsModel(): StorageSettingsViewProps {
	const { t } = useTranslation("settings");
	const { t: tProject } = useTranslation("project");
	const navigate = useNavigate();
	const setConfirm = useSetAtom(confirmDialogAtom);
	const conversationCwd = useAtomValue(defaultConversationCwdAtom);
	const runningSessions = useAtomValue(runningSessionPathsAtom);
	const automationLinks = useAtomValue(automationSessionLinksAtom);
	const [activeSession, setActiveSession] = useAtom(activeSessionAtom);
	const { deleteSession } = useProjectActions();
	const { options: models } = useModelOptions();
	const [scan, setScan] = useState<StorageScan | null>(null);
	const [titles, setTitles] = useState<ReadonlyMap<string, string>>(new Map());
	const [scanning, setScanning] = useState(false);
	const [cleaningId, setCleaningId] = useState<CleanActionId | null>(null);
	const [notice, setNotice] = useState<StorageSettingsViewProps["notice"]>(null);

	const rescan = useCallback(async () => {
		setScanning(true);
		try {
			setScan(await window.vetta.storage.scan());
		} catch {
			setNotice({ tone: "error", text: t("storage.scanFailed") });
		} finally {
			setScanning(false);
		}
	}, [t]);

	// 先显示上次结果再重新扫描，进页面不必对着空白等几秒。
	// biome-ignore lint/correctness/useExhaustiveDependencies: 只在进入页面时扫描一次，切换语言不重扫
	useEffect(() => {
		void window.vetta.storage.getLastScan().then((last) => last && setScan((current) => current ?? last));
		void rescan();
	}, []);

	useEffect(() => {
		if (!conversationCwd) return;
		let cancelled = false;
		void window.vetta.session
			.listSessions(conversationCwd)
			.then((sessions) => {
				if (!cancelled) setTitles(new Map(sessions.map((item) => [item.path, item.name || item.firstMessage])));
			})
			.catch(() => {
				// 标题只是辅助信息，取不到时显示目录名。
			});
		return () => {
			cancelled = true;
		};
	}, [conversationCwd]);

	const clean = useCallback(
		async (id: CleanActionId) => {
			const ids = manualCandidates(scan, id)
				.filter((item) => !item.blocked)
				.map((item) => item.id);
			setCleaningId(id);
			setNotice(null);
			try {
				const result = await window.vetta.storage.clean(ids);
				const skipped = result.items.filter((item) => !item.ok).length;
				const freed = formatSize(result.freedBytes);
				setNotice({
					tone: "info",
					text: skipped > 0 ? t("storage.cleanedPartly", { freed, skipped }) : t("storage.cleaned", { freed }),
				});
			} catch {
				setNotice({ tone: "error", text: t("storage.cleanFailed") });
			} finally {
				setCleaningId(null);
			}
			await rescan();
		},
		[rescan, scan, t],
	);

	const removeConversation = async (cwd: string, sessionPath: string) => {
		setNotice(null);
		try {
			await deleteSession(cwd, sessionPath);
			// 会话没了，标注和正在显示的会话都不能再指向它。
			void window.vetta.conversationTags.forgetConversations([sessionPath]);
			if (activeSession?.sessionPath === sessionPath) setActiveSession(null);
		} catch {
			setNotice({ tone: "error", text: t("storage.deleteFailed") });
		}
		await rescan();
	};

	const confirmRemoveConversation = (name: string, cwd: string, sessionPath: string) => {
		const message = tProject("sidebar.dialogs.deleteSessionMessage", { name });
		const bound = automationLinks.get(sessionPath);
		setConfirm({
			title: tProject("sidebar.dialogs.deleteSessionTitle"),
			message:
				bound?.mode === "same-session"
					? `${message}\n\n${tProject("sidebar.dialogs.deleteBoundSessionHint", { task: bound.taskName })}`
					: message,
			confirmLabel: tProject("sidebar.dialogs.deleteConfirm"),
			variant: "danger",
			onConfirm: () => void removeConversation(cwd, sessionPath),
		});
	};

	const overview = useMemo<StorageSettingsViewProps["overview"]>(() => {
		if (!scan) return null;
		const bytesOf = (id: string) => scan.groups.find((group) => group.id === id)?.bytes ?? 0;
		const cleanable = CLEAN_ACTIONS.map(({ id }) => ({
			id,
			label: t(`storage.actions.${id}.title`),
			bytes: sumBytes(manualCandidates(scan, id)),
		}));
		const yours = YOURS.map((id) => ({
			id,
			label: t(`storage.groups.${id}`),
			bytes: bytesOf(id),
			...(id === "knowledge" ? { onOpen: () => void navigate({ to: "/knowledge" }) } : {}),
		}));
		const required = REQUIRED.map((id) => ({ id, label: t(`storage.groups.${id}`), bytes: bytesOf(id) }));
		return {
			totalBytes: scan.totalBytes,
			shares: [
				{ kind: "cleanable", label: t("storage.shares.cleanable"), bytes: sumBytes(cleanable), items: cleanable },
				{ kind: "yours", label: t("storage.shares.yours"), bytes: sumBytes(yours), items: yours },
				{ kind: "required", label: t("storage.shares.required"), bytes: sumBytes(required), items: required },
			],
		};
	}, [navigate, scan, t]);

	const hasModel = models.length > 0;

	return {
		labels: {
			title: t("tabStorage"),
			description: t("storage.description"),
			total: t("storage.total"),
			scanning: t("storage.scanning"),
			rescan: t("storage.rescan"),
			cleaning: t("storage.cleaning"),
			clean: (size) => t("storage.clean", { size }),
			nothingToClean: t("storage.nothingToClean"),
			assistTitle: t("storage.assistTitle"),
			assistDescription: hasModel ? t("storage.assistDescription") : t("storage.assistNoModel"),
			assistAction: hasModel ? t("storage.assistAction") : t("storage.assistSetupModel"),
			open: t("storage.open"),
			reveal: t("storage.reveal"),
			delete: t("storage.delete"),
			sections: {
				overview: t("section_storage-overview"),
				clean: t("section_storage-clean"),
				largest: t("section_storage-largest"),
			},
			largestDescription: t("storage.largestDescription"),
		},
		overviewSection: SETTINGS_SECTION["storage-overview"],
		cleanSection: SETTINGS_SECTION["storage-clean"],
		largestSection: SETTINGS_SECTION["storage-largest"],
		overview,
		cleanActions: CLEAN_ACTIONS.map(({ id }) => {
			const candidates = manualCandidates(scan, id);
			const ready = candidates.filter((item) => !item.blocked);
			const allBlocked = candidates.length > 0 && ready.length === 0;
			return {
				id,
				title: t(`storage.actions.${id}.title`),
				description: allBlocked ? t("storage.blocked") : t(`storage.actions.${id}.description`),
				bytes: sumBytes(ready),
			};
		}),
		largest: (scan?.largest ?? []).map((owner) => {
			const { sessionPath } = owner;
			const name = owner.path.split("/").at(-1) ?? owner.path;
			const absolutePath = `${scan?.home}/${owner.path}`;
			const title = (sessionPath && titles.get(sessionPath)) || name;
			return {
				id: owner.path,
				title,
				meta: t(`storage.owner.${owner.group}`),
				bytes: owner.bytes,
				...(sessionPath ? { onOpen: () => void openSessionFnRef.current?.(absolutePath, sessionPath) } : {}),
				...(sessionPath && !runningSessions.has(sessionPath)
					? { onDelete: () => confirmRemoveConversation(title, absolutePath, sessionPath) }
					: {}),
				onReveal: () => void window.vetta.shell.showItemInFolder(absolutePath),
			};
		}),
		scanning,
		cleaningId,
		notice,
		onRescan: () => {
			setNotice(null);
			void rescan();
		},
		onClean: (id) => {
			const action = CLEAN_ACTIONS.find((item) => item.id === id);
			if (!action) return;
			const ready = manualCandidates(scan, action.id).filter((item) => !item.blocked);
			setConfirm({
				title: t("storage.confirmTitle", { name: t(`storage.actions.${action.id}.title`) }),
				message: t(`storage.actions.${action.id}.confirm`, {
					size: formatSize(sumBytes(ready)),
					count: ready.length,
				}),
				confirmLabel: t("storage.confirmAction"),
				onConfirm: () => void clean(action.id),
			});
		},
		onAssist: () => {
			if (!hasModel) {
				void navigate({ to: "/settings/$tab", params: { tab: "models" }, search: {} });
			} else if (!startStorageCleanupChat(conversationCwd)) {
				setNotice({ tone: "error", text: t("aiAssist.error.noWorkspace") });
			}
		},
	};
}
