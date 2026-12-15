import type { PluginAppActionExample, PluginContext, PluginJsonSchema } from "@vetta-org/plugin-sdk";
import { throwEntityNotFound } from "../action-errors";
import { createVettaActionRegistrar } from "../action-usage";

type ShortcutsQueryInput = { operation: "help" } | { operation: "get" };
type ShortcutsManageInput =
	| { operation: "set-binding"; id: string; shortcut: string }
	| { operation: "reset-binding"; id: string }
	| { operation: "reset-all-bindings" };

const querySchema: PluginJsonSchema = {
	type: "object",
	oneOf: [
		{ properties: { operation: { const: "help" } }, required: ["operation"], additionalProperties: false },
		{ properties: { operation: { const: "get" } }, required: ["operation"], additionalProperties: false },
	],
};

const manageSchema: PluginJsonSchema = {
	type: "object",
	oneOf: [
		{
			properties: {
				operation: { const: "set-binding" },
				id: { type: "string", minLength: 1 },
				shortcut: { type: "string", minLength: 1 },
			},
			required: ["operation", "id", "shortcut"],
			additionalProperties: false,
		},
		{
			properties: {
				operation: { const: "reset-binding" },
				id: { type: "string", minLength: 1 },
			},
			required: ["operation", "id"],
			additionalProperties: false,
		},
		{
			properties: { operation: { const: "reset-all-bindings" } },
			required: ["operation"],
			additionalProperties: false,
		},
	],
};

const queryExamples: PluginAppActionExample<ShortcutsQueryInput>[] = [
	{ description: "View the shortcuts domain guide and available ids", input: { operation: "help" } },
	{ description: "Read global shortcut bindings", input: { operation: "get" } },
];
const manageExamples: PluginAppActionExample<ShortcutsManageInput>[] = [
	{
		description: "Change New Session to mod+shift+n",
		input: { operation: "set-binding", id: "new-session", shortcut: "mod+shift+n" },
	},
	{ description: "Restore the default key for Open Project", input: { operation: "reset-binding", id: "open-project" } },
	{ description: "Restore all global bindings to defaults", input: { operation: "reset-all-bindings" } },
];

export function registerShortcutsActions(ctx: PluginContext): void {
	const register = createVettaActionRegistrar(ctx, "shortcuts");
	register<ShortcutsQueryInput>({
		id: "shortcuts.query",
		publicId: "shortcuts.query",
		title: "%action.shortcuts.query.title%",
		summary: "%action.shortcuts.query.summary%",
		description:
			'Object argument; operation is "help" or "get". Matches the whole Settings → Shortcuts page: global app shortcuts.',
		keywords: [
			"快捷键",
			"shortcut",
			"hotkey",
			"键盘",
			"绑定",
			"keybinding",
			"new-session",
			"open-project",
			"open-settings",
			"全局快捷键",
		],
		effect: "read",
		inputSchema: querySchema,
		examples: queryExamples,
		handler: async ({ input }) => {
			if (input.operation === "help") {
				return {
					guidance:
						"shortcuts covers the whole Settings → Shortcuts page. bindings: global app shortcuts such as new-session / open-project / open-settings.",
					availableActions: ctx.official.shortcuts.listAvailableActions(),
					actions: [
						{ id: "shortcuts.query", inputSchema: querySchema, examples: queryExamples },
						{ id: "shortcuts.manage", inputSchema: manageSchema, examples: manageExamples },
					],
				};
			}
			return ctx.official.shortcuts.get();
		},
	});
	register<ShortcutsManageInput>({
		id: "shortcuts.manage",
		publicId: "shortcuts.manage",
		title: "%action.shortcuts.manage.title%",
		summary: "%action.shortcuts.manage.summary%",
		description:
			'Object argument; operation is "set-binding" | "reset-binding" | "reset-all-bindings".',
		keywords: ["快捷键", "shortcut", "重置快捷键", "keybinding"],
		effect: "write",
		approval: {
			defaultPresentation: "shortcuts.set-binding",
			presentations: [
				{ id: "shortcuts.set-binding", title: "Confirm shortcut binding change", description: "Show the target action and key combination and allow editing them." },
				{ id: "shortcuts.reset-binding", title: "Confirm restoring one shortcut", description: "Confirm restoring a single action to its default key." },
				{
					id: "shortcuts.reset-all-bindings",
					title: "Confirm restoring all global shortcuts",
					description: "Confirm restoring all global app shortcuts to their defaults.",
				},
			],
			presentationByOperation: {
				"set-binding": "shortcuts.set-binding",
				"reset-binding": "shortcuts.reset-binding",
				"reset-all-bindings": "shortcuts.reset-all-bindings",
			},
		},
		inputSchema: manageSchema,
		examples: manageExamples,
		assertReady: async ({ input }) => {
			if (input.operation !== "set-binding" && input.operation !== "reset-binding") return;
			const available = ctx.official.shortcuts.listAvailableActions();
			if (available.some((action) => action.id === input.id)) return;
			throwEntityNotFound({
				operation: input.operation,
				entity: "shortcut action",
				idField: "id",
				id: input.id,
				queryAction: "shortcuts.query",
				queryExample: { operation: "help" },
				resultIdPath: "availableActions[].id",
				availableIds: available.map((action) => action.id),
			});
		},
		handler: async ({ input }) => {
			if (input.operation === "set-binding") {
				const result = await ctx.official.shortcuts.setBinding(input.id, input.shortcut);
				return { operation: input.operation, id: input.id, shortcut: input.shortcut, ...result };
			}
			if (input.operation === "reset-binding") {
				const result = await ctx.official.shortcuts.resetBinding(input.id);
				return { operation: input.operation, id: input.id, ...result };
			}
			return { operation: input.operation, ...(await ctx.official.shortcuts.resetAllBindings()) };
		},
	});
}
