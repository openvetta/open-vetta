import type { LaunchTipsDefinition } from "./types";

/** 按数字段比较版本号（如 0.6.63）；非数字段按 0 处理。 */
export function compareLaunchTipsVersions(a: string, b: string): number {
	const left = a.split(/[.-]/);
	const right = b.split(/[.-]/);
	const length = Math.max(left.length, right.length);
	for (let i = 0; i < length; i += 1) {
		const diff = toNumber(left[i]) - toNumber(right[i]);
		if (diff !== 0) return diff;
	}
	return 0;
}

function toNumber(part: string | undefined): number {
	if (!part) return 0;
	const value = Number.parseInt(part, 10);
	return Number.isFinite(value) ? value : 0;
}

function withSlides(definitions: readonly LaunchTipsDefinition[]): LaunchTipsDefinition[] {
	return definitions.filter((definition) => definition.slides.length > 0);
}

/** 上次看过 seenVersion，升级到 currentVersion 后该展示哪一组提示（取区间内最新的一组）。 */
export function selectLaunchTipsForUpdate(
	definitions: readonly LaunchTipsDefinition[],
	seenVersion: string,
	currentVersion: string,
): LaunchTipsDefinition | undefined {
	return withSlides(definitions)
		.filter(
			(definition) =>
				compareLaunchTipsVersions(definition.version, seenVersion) > 0 &&
				compareLaunchTipsVersions(definition.version, currentVersion) <= 0,
		)
		.sort((a, b) => compareLaunchTipsVersions(b.version, a.version))[0];
}

/** 当前版本可重播的提示：不高于 currentVersion 的最新一组。 */
export function selectLatestLaunchTips(
	definitions: readonly LaunchTipsDefinition[],
	currentVersion: string,
): LaunchTipsDefinition | undefined {
	return withSlides(definitions)
		.filter((definition) => compareLaunchTipsVersions(definition.version, currentVersion) <= 0)
		.sort((a, b) => compareLaunchTipsVersions(b.version, a.version))[0];
}
