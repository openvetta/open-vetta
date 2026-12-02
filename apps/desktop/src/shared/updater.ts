export type UpdaterPhase = "idle" | "checking" | "available" | "downloading" | "ready" | "installing" | "error";

export interface UpdaterState {
	phase: UpdaterPhase;
	currentVersion: string;
	externallyManaged?: boolean;
	latestVersion?: string;
	releaseNote?: string;
	/** 跨多个版本更新时，中间各版的说明（从新到旧），对话框里折叠显示。 */
	earlierReleaseNotes?: Array<{ version: string; note: string }>;
	/** 0..1 */
	progress?: number;
	downloadedBytes?: number;
	totalBytes?: number;
	assetFileName?: string;
	error?: string;
}
