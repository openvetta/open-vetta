import type { PluginAppActionRegistration, PluginContext } from "@vetta-org/plugin-sdk";
import { describe, expect, it } from "vitest";
import { registerPluginsActions } from "./plugins";

type Registration = PluginAppActionRegistration<{ operation: string }>;

function registerWithHost(hostApiVersion: () => Promise<string>) {
	const registrations: Registration[] = [];
	const ctx = {
		appActions: {
			register: (registration: Registration) => {
				registrations.push(registration);
				return { dispose() {} };
			},
		},
		official: { plugins: { hostApiVersion } },
	} as unknown as PluginContext;
	registerPluginsActions(ctx);
	const query = registrations.find((registration) => registration.id === "plugins.query");
	if (!query) throw new Error("plugins.query not registered");
	return query;
}

describe("plugins.query host operation", () => {
	it("reports the Plugin API version the running host supports, read-only", async () => {
		const query = registerWithHost(async () => "2.16.0");
		expect(query.effect).toBe("read");
		expect(query.approval).toBeUndefined();
		const result = await query.handler({ input: { operation: "host" } } as never);
		expect(result).toEqual({ pluginApiVersion: "2.16.0" });
	});

	it("is a documented operation: schema accepts it and an example shows it", () => {
		const query = registerWithHost(async () => "2.16.0");
		const operations = (query.inputSchema as { oneOf: { properties: { operation: { const: string } } }[] }).oneOf.map(
			(branch) => branch.properties.operation.const,
		);
		expect(operations).toContain("host");
		expect(query.examples?.map((example) => example.input.operation)).toContain("host");
	});
});
