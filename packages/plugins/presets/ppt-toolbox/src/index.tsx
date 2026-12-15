import { definePlugin, type PluginContext } from "@vetta-org/plugin-sdk";
import "./style.css";
import { ATTACHMENT_ID, PptToolboxPanel, setPptToolboxRuntime } from "./PptToolboxPanel";
import { previewRef } from "./panel-model";
import { registerPptTools } from "./pptx/tools";

const TAB_ID = "toolbox";

/** 附件里写给模型的固定意图；append 到用户那句提示词前面，不覆盖用户自己的措辞。 */
const CREATE_INSTRUCTIONS = [
	"The user wants a PowerPoint file. Call create_presentation with a slide outline; do not describe slides in text only.",
	"Write the file name without directories. Keep each slide to one idea and at most 12 short bullets.",
];

function wirePanel(ctx: PluginContext): void {
	setPptToolboxRuntime({
		readDir: (path) => ctx.fs.readDir(path),
		preview: (path) => ctx.ui.previewFile(previewRef(path)),
		attachPrompt: (label) =>
			ctx.ui.setPromptAttachment({
				id: ATTACHMENT_ID,
				label,
				icon: "icon-[solar--presentation-linear]",
				instructions: CREATE_INSTRUCTIONS,
			}),
		clearPrompt: () => ctx.ui.setPromptAttachment(null),
	});
}

export default definePlugin({
	activate(ctx) {
		wirePanel(ctx);
		registerPptTools(ctx);
		ctx.ui.registerActivityTab({
			id: TAB_ID,
			label: "%tab.label%",
			icon: <span className="icon-[solar--presentation-linear] h-4 w-4" />,
			component: PptToolboxPanel,
			// 与工具的 scope_use 对齐：只在会出现演示文稿的场景里提供这张卡。
			scope_use: ["conversation", "project"],
			order: 60,
			// 面板只在用户点开时扫描目录，常驻没必要；列表状态随挂载重建即可。
			retention: "active-only",
		});
	},
	// 刻意不实现 deactivate：宿主在 hot reload 时会先 dispose 旧实例再激活新的，
	// 若这里清空 runtime，可能晚于新的 activate 执行，把正在用的宿主调用置空。
	// 下次 activate 直接覆盖即可（与 image-gen 的处理一致）。
});
