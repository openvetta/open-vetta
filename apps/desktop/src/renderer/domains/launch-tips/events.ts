/** 在「关于 Vetta」里重播当前版本的启动提示。 */
export const LAUNCH_TIPS_REPLAY_EVENT = "vetta-launch-tips-replay";

export function openLaunchTipsReplay(): void {
	window.dispatchEvent(new Event(LAUNCH_TIPS_REPLAY_EVENT));
}
