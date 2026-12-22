import type { SkillInfo } from "@preload/api";
import { type SwarmSkillBee, swarmSkillBee, swarmSkillIconUrl } from "@shared/lib/swarm-skill-bee";
import { inputSegmentsAtom } from "@shared/store/atoms";
import { atom, useAtomValue, useStore } from "jotai";
import { useCallback, useMemo, useState } from "react";
import { useSkillList } from "../../hooks/useSkillList";
import { focusInputEditor, replaceInputSegments } from "../input-bar/editor/inputEditorHandle";
import { swarmSkillInDraft, withSwarmSkill } from "./swarm-choice";

export interface NewSessionSwarmOption {
	readonly name: string;
	readonly label: string;
	readonly description: string;
	/** Image URL for the token in the composer and the button; the picker draws `bee` itself. */
	readonly icon?: string;
	readonly bee: SwarmSkillBee | null;
}

export interface NewSessionSwarmModel {
	readonly options: readonly NewSessionSwarmOption[];
	/** The swarm skill in the draft: the composer is the only record of it, so `/` and this picker always agree. */
	readonly selected: NewSessionSwarmOption | null;
	/** The session is created without the swarm. A swarm skill in the draft overrides it. */
	readonly off: boolean;
	readonly onSelect: (name: string | null) => void;
	readonly onOffChange: (off: boolean) => void;
	/** The form for a new swarm skill is open; closing it reads the list again. */
	readonly creating: boolean;
	readonly onCreatingChange: (creating: boolean) => void;
}

function toOption(skill: SkillInfo): NewSessionSwarmOption {
	const icon = swarmSkillIconUrl(skill);
	return {
		name: skill.name,
		label: skill.alias || skill.name,
		description: skill.description,
		bee: swarmSkillBee(skill),
		...(icon ? { icon } : {}),
	};
}

/** Whether the session about to be created works as a swarm: with a chosen swarm skill, without one, or undecided. */
export function useNewSessionSwarm(cwd: string): NewSessionSwarmModel {
	const store = useStore();
	const [creating, setCreating] = useState(false);
	const { items } = useSkillList({ open: !creating, cwd, filter: "", surface: "commandPalette" });
	const options = useMemo(
		() =>
			items
				.filter((skill) => skill.swarm)
				.sort((a, b) => Number(b.source === "builtin") - Number(a.source === "builtin"))
				.map(toOption),
		[items],
	);
	// Keyed by content: a list reloaded with the same skills must not rebuild the derived atom below.
	const namesKey = options.map((option) => option.name).join("\n");
	const names = useMemo(() => new Set(namesKey.split("\n")), [namesKey]);
	// Derived to a name, so typing does not re-render the page.
	const selectedNameAtom = useMemo(() => atom((get) => swarmSkillInDraft(get(inputSegmentsAtom), names)), [names]);
	const selectedName = useAtomValue(selectedNameAtom);
	const [switchedOff, setSwitchedOff] = useState(false);

	const onSelect = useCallback(
		(name: string | null) => {
			const option = options.find((candidate) => candidate.name === name);
			setSwitchedOff(false);
			replaceInputSegments(
				withSwarmSkill(
					store.get(inputSegmentsAtom),
					names,
					option ? { name: option.name, alias: option.label, icon: option.icon } : null,
				),
			);
			focusInputEditor();
		},
		[names, options, store],
	);
	const onOffChange = useCallback(
		(off: boolean) => {
			if (off && swarmSkillInDraft(store.get(inputSegmentsAtom), names)) onSelect(null);
			setSwitchedOff(off);
		},
		[names, onSelect, store],
	);

	return {
		options,
		selected: options.find((option) => option.name === selectedName) ?? null,
		off: switchedOff && selectedName === null,
		onSelect,
		onOffChange,
		creating,
		onCreatingChange: setCreating,
	};
}
