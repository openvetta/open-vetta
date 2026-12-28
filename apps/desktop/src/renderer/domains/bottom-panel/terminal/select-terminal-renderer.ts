/**
 * 终端渲染器选择。
 *
 * WebGL 最快，但浏览器同时能持有的 WebGL 上下文只有十几个，多开几个终端就会互相踢掉
 * （被踢的那个直接黑屏）。所以只有**当前活动格**用 WebGL，其它格用 xterm 内置的 DOM 渲染器；
 * 关掉硬件加速或拿不到 webgl2 时全部走 DOM。
 *
 * 不挂 @xterm/addon-canvas：它只支持 xterm 5，销毁时会拿已经释放的 core 重建渲染器并抛错。
 */
export type TerminalRendererKind = "webgl" | "dom";

export interface SelectTerminalRendererInput {
	readonly hasWebgl2: boolean;
	readonly hardwareAccelerated: boolean;
	readonly isActiveLeaf: boolean;
}

export function selectTerminalRenderer(input: SelectTerminalRendererInput): TerminalRendererKind {
	if (!input.hasWebgl2 || !input.hardwareAccelerated) return "dom";
	return input.isActiveLeaf ? "webgl" : "dom";
}

export function detectWebgl2Support(create: () => HTMLCanvasElement = () => document.createElement("canvas")): boolean {
	try {
		return create().getContext("webgl2") !== null;
	} catch {
		return false;
	}
}

export interface TerminalWebglAddonLike {
	onContextLoss(listener: () => void): unknown;
	dispose(): void;
}

export interface TerminalWebglControllerOptions<TAddon extends TerminalWebglAddonLike> {
	readonly hasWebgl2: boolean;
	readonly hardwareAccelerated?: boolean;
	readonly createAddon: () => TAddon;
	readonly loadAddon: (addon: TAddon) => void;
}

/**
 * 跟随终端标签活动状态动态挂卸 WebglAddon：
 * 只有当前可见的活动终端持有 WebGL2 上下文与显存纹理，切走后立即 dispose 回落 DOM 渲染器，
 * 切回再重建；若运行中真正触发过 WebGL context loss 则永久停用，防止反复崩溃。
 */
export class TerminalWebglController<TAddon extends TerminalWebglAddonLike = TerminalWebglAddonLike> {
	private addon: TAddon | null = null;
	private contextLost = false;
	private disposed = false;

	constructor(private readonly options: TerminalWebglControllerOptions<TAddon>) {}

	sync(isActiveLeaf: boolean): void {
		if (this.disposed) return;
		const desired = selectTerminalRenderer({
			hasWebgl2: this.options.hasWebgl2,
			hardwareAccelerated: this.options.hardwareAccelerated ?? true,
			isActiveLeaf,
		});
		if (desired !== "webgl" || this.contextLost) {
			this.releaseAddon();
			return;
		}
		if (this.addon) return;
		try {
			const addon = this.options.createAddon();
			addon.onContextLoss(() => {
				if (this.addon !== addon) return;
				this.contextLost = true;
				this.releaseAddon();
			});
			this.options.loadAddon(addon);
			this.addon = addon;
		} catch {
			// WebGL 初始化失败时保持内置 DOM 渲染器，不影响终端可用性。
			this.contextLost = true;
			this.releaseAddon();
		}
	}

	isWebglActive(): boolean {
		return this.addon !== null;
	}

	dispose(): void {
		this.disposed = true;
		this.releaseAddon();
	}

	private releaseAddon(): void {
		const current = this.addon;
		this.addon = null;
		if (!current) return;
		try {
			current.dispose();
		} catch {
			// 终端已销毁时 addon.dispose() 可能重复清理，忽略即可。
		}
	}
}
