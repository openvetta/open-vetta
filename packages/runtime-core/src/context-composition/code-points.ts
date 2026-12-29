/** 与 Array.from(text).length 相同，但不为每个字符分配一个字符串；上下文可达数百万字符。 */
export function countCodePoints(text: string): number {
	let count = text.length;
	for (let index = 0; index < text.length - 1; index += 1) {
		const code = text.charCodeAt(index);
		if (code < 0xd800 || code > 0xdbff) continue;
		const next = text.charCodeAt(index + 1);
		if (next < 0xdc00 || next > 0xdfff) continue;
		count -= 1;
		index += 1;
	}
	return count;
}
