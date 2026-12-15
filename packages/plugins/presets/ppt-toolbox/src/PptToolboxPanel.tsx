import type { PluginFsEntry } from "@vetta-org/plugin-sdk";
import { useActiveConversation, usePromptAttachment, useTranslation } from "@vetta-org/plugin-sdk";
import { Button } from "@vetta-org/ui";
import { type JSX, useCallback, useEffect, useRef, useState } from "react";
import { type PptxFile, formatModified, formatSize, pickPptxFiles } from "./panel-model";
import { PPT_TOOLBOX_REFRESH_EVENT } from "./pptx/refresh";

/** 面板用到的宿主能力；index.tsx 在 activate 时注入，组件本身零 props。 */
export interface PptToolboxRuntime {
	readDir(path: string): Promise<PluginFsEntry[]>;
	preview(path: string): void;
	attachPrompt(label: string): void;
	clearPrompt(): void;
}

export const ATTACHMENT_ID = "ppt-toolbox:create";

let runtime: PptToolboxRuntime | null = null;
export function setPptToolboxRuntime(next: PptToolboxRuntime | null): void {
	runtime = next;
}

/** 列表状态机：用请求序号丢弃迟到的结果，切换会话时旧响应不会覆盖新目录。 */
export function usePptxFiles(cwd: string | null): {
	files: PptxFile[];
	loading: boolean;
	error: string;
	refresh: () => void;
} {
	const [files, setFiles] = useState<PptxFile[]>([]);
	const [loading, setLoading] = useState(false);
	const [error, setError] = useState("");
	const requestId = useRef(0);
	const [tick, setTick] = useState(0);

	useEffect(() => {
		const current = ++requestId.current;
		if (!cwd || !runtime) {
			setFiles([]);
			setLoading(false);
			setError("");
			return;
		}
		setLoading(true);
		setError("");
		runtime
			.readDir(cwd)
			.then((entries) => {
				if (current !== requestId.current) return;
				setFiles(pickPptxFiles(entries));
				setLoading(false);
			})
			.catch((cause: unknown) => {
				if (current !== requestId.current) return;
				setFiles([]);
				setLoading(false);
				setError(cause instanceof Error ? cause.message : String(cause));
			});
	}, [cwd, tick]);

	const refresh = useCallback(() => setTick((value) => value + 1), []);
	return { files, loading, error, refresh };
}

export function PptToolboxPanel(): JSX.Element {
	const { t } = useTranslation();
	const { cwd, isStreaming } = useActiveConversation();
	const { files, loading, error, refresh } = usePptxFiles(cwd);
	const attached = usePromptAttachment();
	const isAttached = attached?.id === ATTACHMENT_ID;

	// 工具写完文件会派发刷新事件；轮次结束再刷一次，兜住 agent 用别的工具动过文件的情况。
	useEffect(() => {
		window.addEventListener(PPT_TOOLBOX_REFRESH_EVENT, refresh);
		return () => window.removeEventListener(PPT_TOOLBOX_REFRESH_EVENT, refresh);
	}, [refresh]);
	const wasStreaming = useRef(isStreaming);
	useEffect(() => {
		if (wasStreaming.current && !isStreaming) refresh();
		wasStreaming.current = isStreaming;
	}, [isStreaming, refresh]);

	const toggleGenerate = (): void => {
		if (!runtime) return;
		if (isAttached) runtime.clearPrompt();
		else runtime.attachPrompt(t("panel.attach.label"));
	};

	const generateButton = (
		<Button type="button" variant={isAttached ? "secondary" : "outline"} size="sm" aria-pressed={isAttached} onClick={toggleGenerate}>
			{isAttached ? t("panel.attach.cancel") : t("panel.attach.label")}
		</Button>
	);

	return (
		<div className="ppt-toolbox flex h-full min-h-0 flex-col overflow-hidden">
			<div className="flex items-center justify-between border-b px-3 py-2" style={{ borderColor: "var(--border)" }}>
				<span className="flex items-center gap-1.5 text-[12px] font-semibold text-foreground/80">
					<span className="icon-[solar--presentation-linear] h-3.5 w-3.5" />
					{t("panel.title")}
				</span>
				<Button type="button" variant="ghost" size="icon-xs" onClick={refresh} title={t("panel.refresh")} aria-label={t("panel.refresh")}>
					<span className="icon-[solar--refresh-linear] h-3.5 w-3.5" />
				</Button>
			</div>
			{error ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-2 p-6 text-center">
					<p className="text-[13px] text-[var(--muted-foreground)]">{t("panel.error")}</p>
					<p className="max-w-xs break-words text-[11px] text-[var(--muted-foreground)]">{error}</p>
				</div>
			) : loading ? (
				<div className="flex flex-1 items-center justify-center p-6">
					<span className="text-[12px] text-[var(--muted-foreground)]">{t("panel.loading")}</span>
				</div>
			) : files.length === 0 ? (
				<div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
					<span className="icon-[solar--presentation-linear] h-10 w-10 text-[var(--muted-foreground)]" />
					<p className="max-w-xs text-[13px] text-[var(--muted-foreground)]">{cwd ? t("panel.empty") : t("panel.noSession")}</p>
					{cwd ? generateButton : null}
				</div>
			) : (
				<div className="flex flex-1 flex-col overflow-y-auto p-2">
					{files.map((file) => (
						<button
							key={file.path}
							type="button"
							onClick={() => runtime?.preview(file.path)}
							title={t("panel.open", { name: file.name })}
							className="group flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-[var(--accent)]"
						>
							<span className="icon-[solar--presentation-linear] h-4 w-4 shrink-0 text-[var(--muted-foreground)]" />
							<span className="min-w-0 flex-1">
								<span className="block truncate text-[13px] text-foreground">{file.name}</span>
								<span className="block truncate text-[11px] text-[var(--muted-foreground)]">
									{[formatSize(file.size), formatModified(file.modifiedAt)].filter(Boolean).join(" · ")}
								</span>
							</span>
							<span className="icon-[solar--eye-linear] h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] opacity-0 transition-opacity group-hover:opacity-100" />
						</button>
					))}
					<div className="mt-auto px-2 pt-2">{generateButton}</div>
				</div>
			)}
		</div>
	);
}
