import { ProviderIcon } from "@vetta-org/theme-ui/shared";
import { PresetProviderRowView } from "@vetta-org/theme-ui/settings";
import { PresetProviderModelsList } from "./PresetProviderModelsList";
import type {
	PresetProviderRow as PresetProviderRowModel,
	PresetProvidersSectionLabels,
} from "./usePresetProvidersSectionModel";

export function PresetProviderRow({
	row,
	description,
	link,
	draftKey,
	saving,
	labels,
	onToggleExpanded,
	onToggleEditor,
	onDraftKeyChange,
	onAdopt,
	onToggleEnabled,
	onRemove,
	onRefreshModels,
	onCopyApiKey,
	onOpenManagedGuide,
}: {
	row: PresetProviderRowModel;
	description?: string;
	link?: { readonly label: string; readonly onOpen: () => void };
	draftKey: string;
	saving: boolean;
	labels: PresetProvidersSectionLabels;
	onToggleExpanded: (row: PresetProviderRowModel) => void;
	onToggleEditor: (row: PresetProviderRowModel) => void;
	onDraftKeyChange: (rowId: string, key: string) => void;
	onAdopt: (row: PresetProviderRowModel) => Promise<void>;
	onToggleEnabled: (row: PresetProviderRowModel, next: boolean) => Promise<void>;
	onRemove: (row: PresetProviderRowModel) => Promise<void>;
	onRefreshModels: (row: PresetProviderRowModel) => Promise<void>;
	onCopyApiKey: (row: PresetProviderRowModel) => Promise<void>;
	onOpenManagedGuide: () => void;
}): JSX.Element {
	const { websiteUrl } = row;
	return (
		<PresetProviderRowView
			row={row}
			description={description}
			link={link}
			draftKey={draftKey}
			saving={saving}
			labels={labels}
			onToggleExpanded={() => onToggleExpanded(row)}
			onToggleEditor={() => onToggleEditor(row)}
			onDraftKeyChange={(key) => onDraftKeyChange(row.id, key)}
			onAdopt={() => void onAdopt(row)}
			onToggleEnabled={(next) => void onToggleEnabled(row, next)}
			onRemove={() => void onRemove(row)}
			onRefreshModels={() => void onRefreshModels(row)}
			onCopyApiKey={() => void onCopyApiKey(row)}
			onOpenManagedGuide={row.managedBy ? onOpenManagedGuide : undefined}
			onOpenWebsite={websiteUrl ? () => void window.vetta.shell.openExternal(websiteUrl) : undefined}
			icon={<ProviderIcon symbol={row.icon} className="h-7 w-7 shrink-0" />}
			modelsList={<PresetProviderModelsList row={row} labels={labels} />}
		/>
	);
}
