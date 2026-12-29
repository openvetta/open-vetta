import type { PluginToolCallSlotToolCall } from "@vetta-org/plugin-sdk";
import { designName } from "../header/canvas-header-action";
import { PRODUCT_SIZES, type ProductType } from "../vetd/product-size";

interface Size {
	width: number;
	height: number;
}

/** 「新建设计」卡片要显示的内容，从 `vetd_create` 的参数与结果里取。 */
export interface CreatedDesign {
	state: "creating" | "created" | "failed" | "cancelled";
	name: string | null;
	product: ProductType | null;
	size: Size | null;
	screens: string[];
	vetdPath: string | null;
	error: string | null;
}

function recordOf(value: unknown): Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function textOf(value: unknown): string | null {
	return typeof value === "string" && value.trim() ? value.trim() : null;
}

function sizeOf(value: unknown): Size | null {
	const { width, height } = recordOf(value);
	return typeof width === "number" && typeof height === "number" && width > 0 && height > 0 ? { width, height } : null;
}

function productOf(value: unknown): ProductType | null {
	return typeof value === "string" && Object.hasOwn(PRODUCT_SIZES, value) ? (value as ProductType) : null;
}

/** 结果不是 JSON 对象时（宿主报的错、中断说明）返回 null，由调用方当普通文字处理。 */
function parseResult(result: string | undefined): Record<string, unknown> | null {
	if (!result) return null;
	try {
		const parsed: unknown = JSON.parse(result);
		return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed) ? recordOf(parsed) : null;
	} catch {
		return null;
	}
}

export function createdDesignOf(call: PluginToolCallSlotToolCall): CreatedDesign {
	const result = parseResult(call.result);
	const product = productOf(call.args.product);
	const vetdPath = textOf(result?.vetdPath);
	// 参数不对时工具正常返回 `ok: false`，调用本身仍算成功。
	const failed = call.status === "error" || call.isError === true || result?.ok === false;
	const state =
		call.status === "pending" ? "creating" : call.status === "cancelled" ? "cancelled" : failed ? "failed" : "created";
	return {
		state,
		name: vetdPath ? designName(vetdPath) : textOf(call.args.name),
		product,
		size: sizeOf(result?.defaultFrameSize) ?? sizeOf(call.args.frameSize) ?? (product ? PRODUCT_SIZES[product] : null),
		screens: Array.isArray(call.args.screens)
			? call.args.screens.map(textOf).filter((screen): screen is string => screen !== null)
			: [],
		vetdPath,
		error: state === "failed" ? (textOf(result?.error) ?? (result ? null : textOf(call.result))) : null,
	};
}
