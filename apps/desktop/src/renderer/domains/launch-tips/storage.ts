/** 上次展示/跳过启动提示时的应用版本；下次启动版本没变就不再重播。 */
export const LAUNCH_TIPS_SEEN_VERSION_KEY = "vetta-launch-tips-seen-version";

export function readLaunchTipsSeenVersion(): string | null {
	try {
		return localStorage.getItem(LAUNCH_TIPS_SEEN_VERSION_KEY) || null;
	} catch {
		return null;
	}
}

export function writeLaunchTipsSeenVersion(version: string): void {
	try {
		localStorage.setItem(LAUNCH_TIPS_SEEN_VERSION_KEY, version);
	} catch {
		// 忽略隐私模式或存储受限
	}
}
