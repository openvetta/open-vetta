export type SwarmSkillDiffLineKind = "added" | "removed" | "context";

export interface SwarmSkillDiffLine {
	readonly kind: SwarmSkillDiffLineKind;
	readonly text: string;
}

/**
 * SKILL.md 很短，按行做最长公共子序列即可得到可读的差异；不引入 diff 依赖。
 */
export function diffSkillLines(before: string, after: string): SwarmSkillDiffLine[] {
	const a = before.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
	const b = after.replace(/\r\n?/g, "\n").replace(/\n$/, "").split("\n");
	const lcs: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
	for (let i = a.length - 1; i >= 0; i--) {
		for (let j = b.length - 1; j >= 0; j--) {
			lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
		}
	}
	const lines: SwarmSkillDiffLine[] = [];
	let i = 0;
	let j = 0;
	while (i < a.length && j < b.length) {
		if (a[i] === b[j]) {
			lines.push({ kind: "context", text: a[i] });
			i++;
			j++;
		} else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
			lines.push({ kind: "removed", text: a[i++] });
		} else {
			lines.push({ kind: "added", text: b[j++] });
		}
	}
	while (i < a.length) lines.push({ kind: "removed", text: a[i++] });
	while (j < b.length) lines.push({ kind: "added", text: b[j++] });
	return lines;
}
