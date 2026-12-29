// @vitest-environment jsdom
import { act, render } from "@testing-library/react";
import { atom, createStore, Provider, useAtomValue } from "jotai";
import { expect, it } from "vitest";
import { ActivityTabMetaHost } from "./ActivityTabMetaHost";
import type { ActivityTabDefinition } from "./types";

it("keeps the collected metas until one of them really changes", () => {
	const source = atom({ busy: 1, noise: 0 });
	const definitions: ActivityTabDefinition[] = [
		{
			id: "swarm",
			source: "builtin",
			component: () => null,
			useMeta: () => ({ label: "Swarm", badge: useAtomValue(source).busy }),
		},
		{ id: "todo", source: "builtin", component: () => null, useMeta: () => null },
	];
	const seen: ReadonlyMap<string, unknown>[] = [];
	const store = createStore();
	render(
		<Provider store={store}>
			<ActivityTabMetaHost definitions={definitions}>
				{(metas) => {
					seen.push(metas);
					return null;
				}}
			</ActivityTabMetaHost>
		</Provider>,
	);
	const first = seen.at(-1);

	act(() => store.set(source, { busy: 1, noise: 1 }));
	expect(seen.at(-1)).toBe(first);

	act(() => store.set(source, { busy: 2, noise: 1 }));
	expect(seen.at(-1)).not.toBe(first);
	expect(seen.at(-1)?.get("swarm")).toEqual({ label: "Swarm", badge: 2 });
	expect(seen.at(-1)?.get("todo")).toBeNull();
});
