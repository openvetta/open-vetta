import { Type } from "@sinclair/typebox";
import { describe, expect, it } from "vitest";
import { ToolArgumentsValidationError, validateToolArguments } from "../src/utils/validation.js";

describe("tool argument validation", () => {
	it("reports only the selected discriminated operation branch", () => {
		const tool = {
			name: "edit",
			description: "Apply typed operations",
			parameters: Type.Object({
				operations: Type.Array(
					Type.Unsafe({
						oneOf: [
							Type.Object({ type: Type.Literal("add"), nodeId: Type.String() }, { additionalProperties: false }),
							Type.Object(
								{ type: Type.Literal("connect"), sourceNodeId: Type.String(), targetNodeId: Type.String() },
								{ additionalProperties: false },
							),
						],
					}),
				),
			}),
		};

		try {
			validateToolArguments(tool, {
				type: "toolCall",
				id: "call",
				name: "edit",
				arguments: { operations: [{ type: "connect", sourceNodeId: "source" }] },
			});
			expect.unreachable("expected validation failure");
		} catch (error) {
			const message = String(error);
			expect(message).toContain("must have required property 'targetNodeId'");
			expect(message).not.toContain("must have required property 'nodeId'");
			expect(message).not.toContain("must be equal to constant");
		}
	});

	it("names an unexpected property instead of returning an opaque additional-properties error", () => {
		const tool = {
			name: "edit",
			description: "Apply one operation",
			parameters: Type.Object({
				operation: Type.Object(
					{ type: Type.Literal("configure"), semanticRole: Type.Optional(Type.String()) },
					{ additionalProperties: false },
				),
			}),
		};

		expect(() =>
			validateToolArguments(tool, {
				type: "toolCall",
				id: "call",
				name: "edit",
				arguments: { operation: { type: "configure", role: "referenceImages" } },
			}),
		).toThrow("must NOT have additional properties 'role'");
	});

	it("exposes structured issues while preserving the existing detailed message", () => {
		const tool = {
			name: "write",
			description: "Write a file",
			parameters: Type.Object({
				path: Type.String(),
				content: Type.String(),
				description: Type.Optional(Type.String({ maxLength: 10 })),
			}),
		};

		try {
			validateToolArguments(tool, {
				type: "toolCall",
				id: "call",
				name: "write",
				arguments: { path: "report.md", description: "far too long", privateContent: "do not expose" },
			});
			expect.unreachable("expected validation failure");
		} catch (error) {
			expect(error).toBeInstanceOf(ToolArgumentsValidationError);
			if (!(error instanceof ToolArgumentsValidationError)) return;
			expect(error.toolName).toBe("write");
			expect(error.issues).toEqual([
				{ path: "content", message: "must have required property 'content'" },
				{ path: "description", message: "must NOT have more than 10 characters" },
			]);
			expect(error.message).toContain('Validation failed for tool "write"');
			expect(error.message).toContain("do not expose");
		}
	});

	it("does not coerce values that already match a later union branch", () => {
		const tool = {
			name: "write_rows",
			description: "Write rows",
			parameters: Type.Object({
				overwrite: Type.Optional(Type.Union([Type.Null(), Type.Boolean()])),
				offset: Type.Optional(Type.Union([Type.Null(), Type.Integer()])),
				note: Type.Optional(Type.Union([Type.Null(), Type.String()])),
				rows: Type.Array(Type.Union([Type.String(), Type.Number(), Type.Boolean(), Type.Null()])),
				target: Type.Union([Type.Object({ id: Type.String() }), Type.Object({ id: Type.Integer() })]),
			}),
		};
		const args = { overwrite: false, offset: 0, note: "", rows: ["5", 5, 0, false, "", null], target: { id: 7 } };

		expect(
			validateToolArguments(tool, { type: "toolCall", id: "call", name: "write_rows", arguments: args }),
		).toEqual(args);
	});

	it("still coerces union values that match no branch, without touching the other arguments", () => {
		const tool = {
			name: "list",
			description: "List items",
			parameters: Type.Object({
				limit: Type.Union([Type.Null(), Type.Integer()]),
				archived: Type.Union([Type.Null(), Type.Boolean()]),
			}),
		};

		expect(
			validateToolArguments(tool, {
				type: "toolCall",
				id: "call",
				name: "list",
				arguments: { limit: "20", archived: false },
			}),
		).toEqual({ limit: 20, archived: false });
	});

	it("reports each failure of a union once", () => {
		const tool = {
			name: "list",
			description: "List items",
			parameters: Type.Object({ limit: Type.Union([Type.Null(), Type.Integer()]) }),
		};

		try {
			validateToolArguments(tool, { type: "toolCall", id: "call", name: "list", arguments: { limit: "many" } });
			expect.unreachable("expected validation failure");
		} catch (error) {
			if (!(error instanceof ToolArgumentsValidationError)) throw error;
			expect(error.issues).toEqual([
				{ path: "limit", message: "must be null" },
				{ path: "limit", message: "must be integer" },
				{ path: "limit", message: "must match a schema in anyOf" },
			]);
		}
	});

	it("accepts nullable union branches and keeps null, matching values and coercion", () => {
		const tool = {
			name: "update",
			description: "Update",
			parameters: Type.Unsafe({
				type: "object",
				properties: {
					values: {
						type: "array",
						items: { anyOf: [{ type: "string", nullable: true }, { type: "number" }] },
					},
					filter: {
						anyOf: [
							{ type: "boolean" },
							{ type: "object", properties: { nullable: { type: "integer", nullable: true } } },
						],
					},
				},
			}),
		};
		const validate = (args: Record<string, unknown>) =>
			validateToolArguments(tool, { type: "toolCall", id: "call", name: "update", arguments: args });

		expect(validate({ values: [5, "5", null], filter: { nullable: null } })).toEqual({
			values: [5, "5", null],
			filter: { nullable: null },
		});
		expect(validate({ filter: { nullable: "7" } })).toEqual({ filter: { nullable: 7 } });
	});

	it.each(["$id", "$anchor"])("accepts union branches that declare %s", (keyword) => {
		const tool = {
			name: "update",
			description: "Update",
			parameters: Type.Unsafe({
				type: "object",
				properties: { value: { anyOf: [{ [keyword]: "text", type: "string" }, { type: "number" }] } },
			}),
		};

		expect(
			validateToolArguments(tool, { type: "toolCall", id: "call", name: "update", arguments: { value: 5 } }),
		).toEqual({ value: 5 });
	});
});
