/**
 * 待画画板：agent 建稿时报上的页面清单，在对应的 frame 写出来之前由画布先摆出空画板。
 *
 * 只存在内存里、只画在画布上，不落成 tsx：宿主的写文件工具要求覆盖已有文件前先读一遍，
 * 预建空文件等于让 agent 每屏多一次读取；中途停下还会留下一堆空白文件。
 */
import type { Disposable, PluginContext, PluginFsApi } from "@vetta-org/plugin-sdk";
import { isFrameFile } from "../../engine/src/routes";
import type { FrameActivity } from "./design-runtime";

export interface PlannedFrame {
	/** 预计的 frame id；agent 没按 `id: 标题` 写时是占位 id，只用来做 key。 */
	readonly id: string;
	readonly title: string;
}

export interface FramePlan {
	readonly sessionId: string;
	readonly size: { readonly width: number; readonly height: number };
	readonly frames: readonly PlannedFrame[];
}

const MAX_PLANNED = 20;
const NONE: readonly PlannedFrame[] = [];

/** 设计包路径 → 清单。 */
const plans = new Map<string, FramePlan>();
const listeners = new Set<() => void>();

function emit(): void {
	for (const listener of listeners) listener();
}

export function onPlannedFrames(listener: () => void): () => void {
	listeners.add(listener);
	return () => listeners.delete(listener);
}

export function framePlanOf(vetdPath: string): FramePlan | null {
	return plans.get(vetdPath) ?? null;
}

/**
 * `home: 首页` → id + 标题；只有一个 slug 时两者相同；其余整句当标题。
 * 没给清单（落地页、海报）就是一块以设计名为题的画板。
 */
export function parsePlannedFrames(screens: unknown, fallbackTitle: string): PlannedFrame[] {
	const seen = new Set<string>();
	const frames: PlannedFrame[] = [];
	for (const raw of Array.isArray(screens) ? screens : []) {
		if (typeof raw !== "string" || raw.trim() === "") continue;
		if (frames.length >= MAX_PLANNED) break;
		const text = raw.trim();
		const match = /^([a-z0-9][\w-]*)(?:\s*[:：]\s*(.+))?$/i.exec(text);
		const id = match?.[1] ?? `planned:${frames.length}`;
		if (seen.has(id)) continue;
		seen.add(id);
		frames.push({ id, title: match?.[2] ?? text });
	}
	return frames.length > 0 ? frames : [{ id: "planned:0", title: fallbackTitle }];
}

export function planFrames(vetdPath: string, plan: FramePlan): void {
	plans.set(vetdPath, plan);
	emit();
}

/**
 * 还没画出来的那些。清单外的 frame 每多一个就从头顶掉一块：agent 改了主意换个 id 落盘时，
 * 画布上不能既有画好的那屏、又留着它的空位。
 */
export function remainingPlanned(plan: FramePlan | null, frameIds: readonly string[]): readonly PlannedFrame[] {
	if (!plan) return NONE;
	const planned = new Set(plan.frames.map((frame) => frame.id));
	const present = new Set(frameIds);
	const strangers = frameIds.filter((id) => !planned.has(id)).length;
	return plan.frames.filter((frame) => !present.has(frame.id)).slice(strangers);
}

/** 每块空画板的活动态。正在写的 frame 不在清单里时，记到最前面那块空闲画板上。 */
export function plannedActivity(
	remaining: readonly PlannedFrame[],
	frameIds: readonly string[],
	activity: ReadonlyMap<string, FrameActivity>,
): ReadonlyMap<string, FrameActivity> {
	const result = new Map<string, FrameActivity>();
	const known = new Set(frameIds);
	for (const frame of remaining) {
		known.add(frame.id);
		const own = activity.get(frame.id);
		if (own) result.set(frame.id, own);
	}
	for (const [id, kind] of activity) {
		if (known.has(id)) continue;
		const free = remaining.find((frame) => !result.has(frame.id));
		if (!free) break;
		result.set(free.id, kind);
	}
	return result;
}

/**
 * 回合结束：已经动笔的设计，没画到的就是不画了，撤掉空画板。一屏都没有时留着——
 * 多半是停下来等用户选设计方向，下一回合还要接着画。
 */
export async function settlePlannedFrames(fs: PluginFsApi, sessionId: string): Promise<void> {
	for (const [vetdPath, plan] of [...plans]) {
		if (plan.sessionId !== sessionId) continue;
		const entries = await fs.readDir(`${vetdPath}/frames`).catch(() => []);
		const started = entries.some(
			(entry) => !entry.isDirectory && entry.name.endsWith(".tsx") && isFrameFile(entry.name),
		);
		// 读目录期间清单可能已经换过。
		if (started && plans.get(vetdPath) === plan) {
			plans.delete(vetdPath);
			emit();
		}
	}
}

/** Stop 覆盖后台会话；用户按停止时没有 Stop，由 index.tsx 的 turn-end 补上。 */
export function registerPlannedFramesCleanup(ctx: PluginContext): Disposable {
	return ctx.agent.registerHook({
		id: "vetd-planned-frames-stop",
		eventName: "Stop",
		scope_use: ["project", "conversation"],
		handler: ({ session }) => {
			// 不等：撤空画板不该拖住回合结束。
			void settlePlannedFrames(ctx.fs, session.id);
		},
	});
}

export function resetPlannedFramesForTest(): void {
	plans.clear();
	listeners.clear();
}
