import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	CatalogRoutedRuntimeHostSessionBackend,
	RuntimeHost,
	type RuntimeHostSessionAssembly,
	type RuntimeHostSessionBackend,
	type RuntimeSessionCatalog,
	type RuntimeSessionCreateRequest,
} from "@vetta/runtime-core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createDesktopHistoricalSessionFormat } from "./historical-session-format.js";
import {
	createDesktopHistoricalSessionPathResolver,
	DesktopHistoricalSessionImportBackend,
	DesktopHistoricalSessionImportError,
} from "./historical-session-import-backend.js";

const temporaryRoots = new Set<string>();

afterEach(async () => {
	await Promise.all([...temporaryRoots].map((root) => rm(root, { force: true, recursive: true })));
	temporaryRoots.clear();
});

describe("Desktop historical session import", () => {
	it("imports supported historical data before opening the production Runtime", async () => {
		const fixture = await createFixture(historicalSession("hello"));
		const sourceContent = await readFile(fixture.sourcePath, "utf8");
		const assembly = {} as RuntimeHostSessionAssembly;
		const createAssembly = vi.fn<(request: RuntimeSessionCreateRequest) => Promise<RuntimeHostSessionAssembly>>();
		createAssembly.mockResolvedValue(assembly);
		const backend = new DesktopHistoricalSessionImportBackend({ createAssembly });

		await expect(backend.createAssembly(createRequest(fixture.sourcePath, fixture.targetRootDir))).resolves.toBe(
			assembly,
		);
		expect(createAssembly).toHaveBeenCalledWith(
			expect.objectContaining({
				sessionDir: fixture.targetRootDir,
				sessionPath: expect.stringMatching(/\.conversation\.jsonl$/),
			}),
		);
		expect(await readFile(fixture.sourcePath, "utf8")).toBe(sourceContent);
	});

	it("rejects incompatible content without invoking the Runtime or creating a target", async () => {
		const fixture = await createFixture(
			jsonLines([
				header(4),
				{
					type: "future_entry",
					id: "future-1",
					parentId: null,
					timestamp: "2026-01-01T00:00:01.000Z",
				},
			]),
		);
		const createAssembly = vi.fn<(request: RuntimeSessionCreateRequest) => Promise<RuntimeHostSessionAssembly>>();
		const backend = new DesktopHistoricalSessionImportBackend({ createAssembly });

		await expect(
			backend.createAssembly(createRequest(fixture.sourcePath, fixture.targetRootDir)),
		).rejects.toMatchObject({
			name: "DesktopHistoricalSessionImportError",
			incompatibility: {
				errorCode: "session_version_unsupported",
				sourceVersion: 4,
			},
		});
		expect(createAssembly).not.toHaveBeenCalled();
		await expect(readFile(fixture.targetRootDir)).rejects.toMatchObject({ code: "ENOENT" });
	});

	describe("when the Runtime resolves historical paths before opening", () => {
		// 生产组合对同一 Session id 只允许一个活动实例，第二次组合会直接报错；关闭时释放。
		function runtimeWithSingleOwnerBackend() {
			const open = new Set<string>();
			const createAssembly = async (request: RuntimeSessionCreateRequest) => {
				const sessionPath = request.sessionPath ?? "";
				const sessionId = sessionPath.endsWith(".conversation.jsonl") ? sessionPath : "unexpected-historical-path";
				if (open.has(sessionId)) {
					throw new Error(`Coding Agent image configuration scope is already registered: ${sessionId}`);
				}
				open.add(sessionId);
				const created = sessionAssembly(sessionId, sessionPath);
				return {
					...created,
					lifecycle: {
						...created.lifecycle,
						dispose: async () => {
							open.delete(sessionId);
						},
					},
				};
			};
			const runtimeBackend: RuntimeHostSessionBackend = { createAssembly };
			const historicalCatalog = createDesktopHistoricalSessionFormat().sessionCatalog;
			const conversationCatalog = {
				ownsSession: async (sessionPath: string) => sessionPath.endsWith(".conversation.jsonl"),
			} as RuntimeSessionCatalog;
			const runtime = new RuntimeHost({
				sessionBackend: new CatalogRoutedRuntimeHostSessionBackend({
					defaultBackend: runtimeBackend,
					routes: [
						{ catalog: historicalCatalog, backend: new DesktopHistoricalSessionImportBackend(runtimeBackend) },
						{ catalog: conversationCatalog, backend: runtimeBackend },
					],
				}),
				resolveSessionPath: createDesktopHistoricalSessionPathResolver(historicalCatalog),
			});
			return { runtime, open };
		}

		it("opens the historical entry onto the conversation already imported from it", async () => {
			const fixture = await createFixture(historicalSession("hello"));
			const { runtime, open } = runtimeWithSingleOwnerBackend();
			const config = { sessionPath: fixture.sourcePath, sessionDir: fixture.targetRootDir };

			const fromHistory = await runtime.createSession(config);
			const importedPath = runtime.getSessionView(fromHistory.sessionId).sessionPath;
			expect(importedPath).toMatch(/\.conversation\.jsonl$/);

			await expect(runtime.createSession(config)).resolves.toEqual(fromHistory);
			await expect(runtime.createSession({ sessionPath: importedPath })).resolves.toEqual(fromHistory);
			// 三次打开只组合出一个落在导入文件上的活动实例。
			expect([...open]).toEqual([importedPath]);
			await runtime.close();
			expect(open.size).toBe(0);
		});

		it("reuses the imported conversation when it was opened before the historical entry", async () => {
			const fixture = await createFixture(historicalSession("hello"));
			const config = { sessionPath: fixture.sourcePath, sessionDir: fixture.targetRootDir };
			const first = runtimeWithSingleOwnerBackend();
			const imported = await first.runtime.createSession(config);
			const importedPath = first.runtime.getSessionView(imported.sessionId).sessionPath;
			await first.runtime.close();

			expect(first.open.size).toBe(0);

			const { runtime, open } = runtimeWithSingleOwnerBackend();
			const fromImported = await runtime.createSession({ sessionPath: importedPath });
			await expect(runtime.createSession(config)).resolves.toEqual(fromImported);
			expect([...open]).toEqual([importedPath]);
			await runtime.close();
			expect(open.size).toBe(0);
		});

		it("leaves Runtime conversation paths untouched", async () => {
			const fixture = await createFixture(historicalSession("hello"));
			const resolve = createDesktopHistoricalSessionPathResolver(
				createDesktopHistoricalSessionFormat().sessionCatalog,
			);
			const conversationPath = join(fixture.targetRootDir, "missing.conversation.jsonl");

			await expect(resolve({ sessionPath: conversationPath })).resolves.toBe(conversationPath);
		});
	});

	it("exposes a typed import error", () => {
		const error = new DesktopHistoricalSessionImportError({
			kind: "session-incompatible",
			status: "not-representable",
			sourcePath: "C:/sessions/future.jsonl",
			errorCode: "session_version_unsupported",
			sourceVersion: 4,
		});

		expect(error.message).toContain("session_version_unsupported");
	});
});

async function createFixture(content: string): Promise<{ sourcePath: string; targetRootDir: string }> {
	const root = await mkdtemp(join(tmpdir(), "vetta-desktop-historical-import-"));
	temporaryRoots.add(root);
	const sourcePath = join(root, "historical.jsonl");
	const targetRootDir = join(root, "conversations");
	await writeFile(sourcePath, content, "utf8");
	return { sourcePath, targetRootDir };
}

function createRequest(sourcePath: string, sessionDir: string): RuntimeSessionCreateRequest {
	return {
		sessionPath: sourcePath,
		sessionDir,
		executionMode: "full-access",
		getSessionId: () => undefined,
	};
}

function sessionAssembly(sessionId: string, sessionPath: string): RuntimeHostSessionAssembly {
	return {
		lifecycle: { sessionId, sessionPath, dispose: async () => {} },
		historyReader: { readHistory: () => [] },
		historyController: {} as RuntimeHostSessionAssembly["historyController"],
		executionController: { isBusy: () => false, reconfigure: async () => {} },
		workspaceView: { readWorkingDirectory: () => undefined },
		configurationController: {} as RuntimeHostSessionAssembly["configurationController"],
		modelController: {} as RuntimeHostSessionAssembly["modelController"],
		modelView: {} as RuntimeHostSessionAssembly["modelView"],
		corePorts: {
			turnControl: {} as RuntimeHostSessionAssembly["corePorts"]["turnControl"],
			eventStream: { subscribe: () => () => {} },
			stateReader: {} as RuntimeHostSessionAssembly["corePorts"]["stateReader"],
		},
	};
}

function historicalSession(content: string): string {
	return jsonLines([
		header(3),
		{
			type: "message",
			id: "user-1",
			parentId: null,
			timestamp: "2026-01-01T00:00:01.000Z",
			message: { role: "user", content, timestamp: 1 },
		},
	]);
}

function header(version: number) {
	return {
		type: "session",
		version,
		id: "historical-source",
		timestamp: "2026-01-01T00:00:00.000Z",
		cwd: "C:/historical-workspace",
	};
}

function jsonLines(records: readonly unknown[]): string {
	return `${records.map((record) => JSON.stringify(record)).join("\n")}\n`;
}
