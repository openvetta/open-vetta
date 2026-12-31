// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useProjectRemoteHost } from "./useProjectRemoteHost";

const visited = vi.hoisted((): unknown[] => []);
vi.mock("@tanstack/react-router", () => ({ useNavigate: () => (target: unknown) => visited.push(target) }));
vi.mock("react-i18next", () => {
	const t = (key: string) => key;
	return { useTranslation: () => ({ t }) };
});

type StatusEvent = { hostId: string; status: string };

function stubSsh(): (event: StatusEvent) => void {
	const listeners = new Set<(event: StatusEvent) => void>();
	Object.defineProperty(window, "vetta", {
		configurable: true,
		value: {
			ssh: {
				listHosts: async () => [{ id: "host-1", label: "ubuntu", target: "root@10.0.0.2", port: 2222 }],
				onHostsChanged: () => () => {},
				getHostStatus: async () => "disconnected",
				onHostStatusChanged: (listener: (event: StatusEvent) => void) => {
					listeners.add(listener);
					return () => listeners.delete(listener);
				},
			},
		},
	});
	return (event) => {
		for (const listener of listeners) listener(event);
	};
}

it("tells which machine a remote project lives on and follows its connection", async () => {
	const emit = stubSsh();
	const { result } = renderHook(() => useProjectRemoteHost("ssh://host-1/srv/app"));
	await waitFor(() =>
		expect(result.current).toMatchObject({
			label: "ubuntu",
			target: "root@10.0.0.2:2222",
			remotePath: "/srv/app",
			status: { tone: "idle", label: "detail.remote.disconnected" },
		}),
	);

	act(() => emit({ hostId: "another", status: "unverifiable" }));
	expect(result.current?.status?.tone).toBe("idle");
	act(() => emit({ hostId: "host-1", status: "connected" }));
	expect(result.current?.status).toEqual({ tone: "connected", label: "detail.remote.connected" });

	result.current?.onOpen();
	expect(visited).toEqual([{ to: "/settings/$tab", params: { tab: "sshHosts" }, search: {} }]);
});

it("has nothing to show for a local project", () => {
	stubSsh();
	expect(renderHook(() => useProjectRemoteHost("/work/app")).result.current).toBeNull();
});
