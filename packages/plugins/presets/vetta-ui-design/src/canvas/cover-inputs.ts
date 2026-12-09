/**
 * 画廊封面「该不该重新合成」的判据。
 *
 * 封面只取决于三样东西：有哪些 frame、各自的位置尺寸、各自是哪张位图。画布上别的
 * 状态变化——选中、取消选中、平移、缩放、量内容高度——都会换掉 manifest.frames 或
 * rasterOf 的引用，但封面画出来一模一样，不该为此再跑一次合成。
 */

/**
 * 位图的指纹：长度加中段与末尾各一截。data URL 动辄几 MB，整串拼进键里本身就是负担；
 * jpeg 的开头是固定的文件头，区分不了内容，所以取中段和末尾。
 *
 * 指纹撞上（等长且两段都相同、中间却不同）的代价只是封面晚一版更新，离开画布时那次
 * 合成会补上；对一张缩略图来说可以接受。
 */
function rasterFingerprint(dataUrl: string | null): string {
	if (dataUrl === null) return "-";
	const middle = Math.floor(dataUrl.length / 2);
	return `${dataUrl.length}:${dataUrl.slice(middle, middle + 32)}:${dataUrl.slice(-32)}`;
}

/** 封面输入的键：键相同，合成结果就相同。 */
export function coverInputsKey(
	vetdPath: string,
	frames: readonly { id: string; x: number; y: number; width: number; height: number }[],
	rasterOf: (frameId: string) => string | null,
): string {
	const parts = [vetdPath];
	for (const frame of frames) {
		parts.push(
			`${frame.id}@${frame.x},${frame.y},${frame.width}x${frame.height}#${rasterFingerprint(rasterOf(frame.id))}`,
		);
	}
	return parts.join("\n");
}
