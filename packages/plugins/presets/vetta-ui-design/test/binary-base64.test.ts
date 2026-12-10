import { afterEach, describe, expect, it, vi } from "vitest";
import { bytesToBase64, bytesToBase64Async } from "../src/shared/binary";

/** 比同步版的分块（32KB）大，且不是 3 的倍数：分块边界与补位都走到。 */
const sample = Uint8Array.from({ length: 100_001 }, (_, index) => (index * 31 + 7) % 256);

type WithNative = { toBase64?: unknown };

/** 这台 Electron 没有原生 toBase64；跑测试的 Node 可能有，摘掉它才走得到要测的那条路。 */
function withoutNativeToBase64<T>(run: () => Promise<T>): Promise<T> {
	const proto = Uint8Array.prototype as WithNative;
	const native = Object.getOwnPropertyDescriptor(proto, "toBase64");
	if (native) delete proto.toBase64;
	return run().finally(() => {
		if (native) Object.defineProperty(proto, "toBase64", native);
	});
}

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllGlobals();
});

describe("bytesToBase64Async", () => {
	it("没有原生 toBase64 时交给 FileReader 编码，结果与同步版一字不差", async () => {
		const read = vi.spyOn(FileReader.prototype, "readAsDataURL");
		const encoded = await withoutNativeToBase64(() => bytesToBase64Async(sample));
		expect(encoded).toBe(bytesToBase64(sample));
		expect(read).toHaveBeenCalledTimes(1);
	});

	it("空内容得到空串", async () => {
		expect(await withoutNativeToBase64(() => bytesToBase64Async(new Uint8Array()))).toBe("");
	});

	it("没有 FileReader 的环境退回同步版", async () => {
		vi.stubGlobal("FileReader", undefined);
		expect(await withoutNativeToBase64(() => bytesToBase64Async(sample))).toBe(bytesToBase64(sample));
	});
});
