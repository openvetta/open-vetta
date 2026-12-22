import { currentScenarioAtom, inputSegmentsAtom } from "@shared/store/atoms";
import { showToast } from "@shared/store/toast-atoms";
import { useAtomValue, useStore } from "jotai";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/**
 * Why the current composer cannot start a swarm, or null when it can.
 * - scenario: not a desktop conversation or project session (IM, automation, …);
 * - switched-off: the swarm switch in settings is off;
 * - session: this session was created without the swarm (the switch only reaches sessions created after it).
 */
export type SwarmUnavailableReason = "scenario" | "switched-off" | "session";

export const SWARM_UNAVAILABLE_REASON_KEYS = {
	scenario: "slashPanel.swarm.unavailable.scenario",
	"switched-off": "slashPanel.swarm.unavailable.switchedOff",
	session: "slashPanel.swarm.unavailable.session",
} as const;

function isDesktopScenario(scenario: string | null): boolean {
	return scenario === null || scenario === "conversation" || scenario === "project";
}

/**
 * Same reading as the main process: a session can run a swarm when it was created with the swarm
 * extension (resolve-session-config fixes that at creation); a session not created yet follows the switch.
 */
async function readUnavailableReason(
	scenario: string | null,
	runtimeId: string | undefined,
): Promise<SwarmUnavailableReason | null> {
	if (!isDesktopScenario(scenario)) return "scenario";
	const switchedOff = window.vetta.config.get().then((config) => config.experimental?.swarm === false);
	if (!runtimeId) return (await switchedOff) ? "switched-off" : null;
	if (await window.vetta.session.swarm.available(runtimeId)) return null;
	return (await switchedOff) ? "switched-off" : "session";
}

/** Read again each time the panel opens. Unknown until read: treated as available, the send path checks again. */
export function useSwarmAvailability(runtimeId: string | undefined, open: boolean): SwarmUnavailableReason | null {
	const scenario = useAtomValue(currentScenarioAtom);
	const [reason, setReason] = useState<SwarmUnavailableReason | null>(null);

	useEffect(() => {
		if (!open) return;
		let alive = true;
		readUnavailableReason(scenario, runtimeId).then(
			(next) => {
				if (alive) setReason(next);
			},
			() => undefined,
		);
		return () => {
			alive = false;
		};
	}, [open, runtimeId, scenario]);

	return isDesktopScenario(scenario) ? reason : "scenario";
}

/**
 * A draft that invokes a swarm skill where no swarm can run is not sent: the queen could not do what
 * the skill asks. The draft stays and a toast says why. Returns true when it held the draft back.
 */
export function useSwarmSkillSendGate(runtimeId: string | undefined, cwd: string | undefined): () => Promise<boolean> {
	const { t } = useTranslation("chat");
	const store = useStore();
	return useCallback(async () => {
		const names = new Set(
			store.get(inputSegmentsAtom).flatMap((segment) => (segment.kind === "skill" ? [segment.name] : [])),
		);
		if (names.size === 0) return false;
		const reason = await readUnavailableReason(store.get(currentScenarioAtom), runtimeId).catch(() => null);
		if (!reason) return false;
		const skills = await window.vetta.skills.list(cwd).catch(() => []);
		const swarmSkill = skills.find((skill) => skill.swarm && names.has(skill.name));
		if (!swarmSkill) return false;
		showToast({
			variant: "info",
			title: t("slashPanel.swarm.blockedTitle", { name: swarmSkill.alias || swarmSkill.name }),
			message: t(SWARM_UNAVAILABLE_REASON_KEYS[reason]),
		});
		return true;
	}, [cwd, runtimeId, store, t]);
}
