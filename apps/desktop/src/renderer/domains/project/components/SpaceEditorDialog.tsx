import {
	DEFAULT_SPACE_ICON,
	SPACE_NAME_MAX_LENGTH,
	spaceEditorAtom,
	spaceShowsSiblingProjects,
	spacesAtom,
} from "@shared/store/spaces";
import type { Space } from "@shared/store/spaces";
import { SpaceEditorDialogView } from "@vetta-org/theme-ui/settings";
import { useLocation } from "@tanstack/react-router";
import { useAtom, useStore } from "jotai";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { moveSpaceItem, useSpaceNavigation } from "../hooks/useSpaceNavigation";

type SpaceEditor = NonNullable<ReturnType<typeof spaceEditorAtom.read>>;

export function SpaceEditorDialog(): JSX.Element | null {
	const [editor, setEditor] = useAtom(spaceEditorAtom);
	return editor ? <SpaceEditor key={editor.space?.id ?? "new"} editor={editor} onClose={() => setEditor(null)} /> : null;
}

function SpaceEditor({ editor, onClose }: { editor: SpaceEditor; onClose: () => void }): JSX.Element {
	const { t } = useTranslation("project");
	const store = useStore();
	const pathname = useLocation({ select: (location) => location.pathname });
	const switchSpace = useSpaceNavigation();
	const [name, setName] = useState(editor.space?.name ?? "");
	const [siblingProjects, setSiblingProjects] = useState(editor.space ? spaceShowsSiblingProjects(editor.space) : true);
	const id = editor.space?.id;
	const canSave = Boolean(name.trim());
	const save = (): void => {
		if (!canSave) return;
		const space: Space = {
			id: id ?? crypto.randomUUID(),
			name: name.trim(),
			icon: DEFAULT_SPACE_ICON,
			...(siblingProjects ? {} : { siblingProjects: false }),
		};
		store.set(spacesAtom, (state) => ({
			...state,
			spaces: id
				? state.spaces.map((item) => {
						if (item.id !== id) return item;
						const { siblingProjects: _previous, ...rest } = item;
						return { ...rest, name: space.name, ...(siblingProjects ? {} : { siblingProjects: false }) };
					})
				: [...state.spaces, space],
		}));
		if (editor.move) moveSpaceItem(store, pathname, editor.move, space.id);
		else if (!id) void switchSpace(space.id);
		onClose();
	};
	return (
		<SpaceEditorDialogView
			labels={{
				title: t(id ? "spaces.edit" : "spaces.new"),
				description: t("spaces.editorDescription"),
				name: t("spaces.name"),
				namePlaceholder: t("spaces.name"),
				siblingProjects: t("spaces.siblingProjects"),
				siblingProjectsDescription: t("spaces.siblingProjectsDescription"),
				cancel: t("spaces.cancel"),
				save: t("spaces.save"),
			}}
			name={name}
			nameMaxLength={SPACE_NAME_MAX_LENGTH}
			siblingProjects={siblingProjects}
			canSave={canSave}
			onNameChange={setName}
			onSiblingProjectsChange={setSiblingProjects}
			onCancel={onClose}
			onSave={save}
		/>
	);
}
