/** 指针按在某个 frame 上、还没松手时记下的：按的是谁，按下那一刻哪一帧是活体。 */
export interface PressHold {
	frameId: string;
	liveFrameId: string | null;
}

/**
 * 位图化时「必须保持活体」的那一帧：单独选中的那个。交互模式下一帧都不留：画布整个被
 * 盖住，唯一在看的渲染树是交互视图里那一份。
 *
 * 按着还没松手时活体不换人。按下就选中，选中的那一帧本该立刻转活体；可这一按多半是拖动的
 * 起手，挂 iframe、把整页内容头一次画出来都落在拖动途中：实测极限稿里拖一个没选中的
 * frame，起手约 250ms 处卡一个 80ms 的帧，拖动的跟手延迟 p95 80ms；松手再换是 25ms，
 * 拖动途中屏上只有位图在跟着走。被按的 frame 中途没了（agent 删了它）就当已经松手，
 * 不然松手的事件到不了，活体会一直停在旧的那一帧上。
 */
export function liveFrameIdOf(input: {
	suspended: boolean;
	activeFrameId: string | null;
	pressHold: PressHold | null;
	frames: readonly { id: string }[];
}): string | null {
	const { suspended, activeFrameId, pressHold, frames } = input;
	if (suspended) return null;
	if (pressHold !== null && frames.some((frame) => frame.id === pressHold.frameId)) return pressHold.liveFrameId;
	return activeFrameId;
}
