import {
	Button,
	cn,
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuTrigger,
} from "@vetta-org/ui";
import { type ContextMenuNode, ContextMenuNodes, ContextMenuView } from "@vetta-org/theme-ui/shared";
import { useNavigate } from "@tanstack/react-router";
import type { TFunction } from "i18next";
import { memo, useState } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useAbilityText } from "../hooks/useAbilityText";
import { canMakeSwarmSkill, canSharePlugin, isAbilityListedInDiscover } from "../lib/ability-catalog-query";
import type { AbilitiesModel, AbilityItem, McpAbility } from "../types";
import { AbilityIcon } from "./AbilityIcon";
import { AbilityStatusBadges } from "./AbilityBadges";
import { AbilityOperationStatus } from "./AbilityOperationStatus";
import { loadAbilityDetailView } from "./detail/loadAbilityDetailView";

function mcpMenuNodes(item: McpAbility, model: AbilitiesModel, t: TFunction<"abilities">): ContextMenuNode[] {
	const nodes: ContextMenuNode[] = [];
	if (item.setupRequired) {
		nodes.push({
			kind: "item",
			id: "finish-setup",
			label: t("actions.finishSetup"),
			iconClassName: "icon-[solar--settings-linear]",
			onSelect: () => model.setup(item),
		});
	}
	if (item.usesOAuth) {
		nodes.push({
			kind: "item",
			id: "account",
			label: t(item.authorized ? "actions.disconnectAccount" : "actions.connectAccount"),
			iconClassName: item.authorized
				? "icon-[solar--link-broken-linear]"
				: "icon-[solar--shield-keyhole-linear]",
			onSelect: () => (item.authorized ? model.revokeAuthorization(item) : model.setup(item)),
		});
	}
	if (item.canConfigure) {
		nodes.push({
			kind: "item",
			id: "configure",
			label: t("actions.configure"),
			iconClassName: "icon-[solar--key-minimalistic-square-linear]",
			onSelect: () => model.configure(item),
		});
	}
	if (item.canEdit) {
		nodes.push({
			kind: "item",
			id: "edit",
			label: t("actions.edit"),
			iconClassName: "icon-[solar--pen-2-linear]",
			onSelect: () => model.edit(item),
		});
	}
	return nodes;
}

/** 已装能力的操作，「更多」按钮与右键菜单共用。 */
function installedMenuNodes({
	item,
	title,
	model,
	onOpenDetail,
	t,
}: {
	item: AbilityItem;
	title: string;
	model: AbilitiesModel;
	onOpenDetail: () => void;
	t: TFunction<"abilities">;
}): ContextMenuNode[] {
	const nodes: ContextMenuNode[] = [
		{
			kind: "item",
			id: "details",
			label: t("actions.viewDetails"),
			iconClassName: "icon-[solar--eye-linear]",
			onSelect: onOpenDetail,
		},
	];
	if (canSharePlugin(item)) {
		nodes.push({
			kind: "item",
			id: "share",
			label: t("actions.share"),
			iconClassName: "icon-[solar--share-linear]",
			onSelect: () => void model.sharePlugin(item, title),
		});
	}
	if (item.type === "plugin") {
		nodes.push({
			kind: "item",
			id: "reload",
			label: item.pendingVersion
				? t("plugin.reloadVersion", { version: item.pendingVersion })
				: t("actions.reload"),
			iconClassName: "icon-[solar--restart-linear]",
			onSelect: () => model.reloadPlugin(item),
		});
	}
	if (item.needsUpdate) {
		nodes.push({
			kind: "item",
			id: "update",
			label: t("actions.update"),
			iconClassName: "icon-[solar--refresh-linear]",
			onSelect: () => (item.type === "bundle" ? onOpenDetail() : model.install(item)),
		});
	}
	if (item.type === "mcp") nodes.push(...mcpMenuNodes(item, model, t));
	if (canMakeSwarmSkill(item)) {
		nodes.push({
			kind: "item",
			id: "make-swarm-skill",
			label: t("actions.makeSwarmSkill"),
			iconClassName: "icon-[solar--users-group-rounded-linear]",
			onSelect: () => model.makeSwarmSkill(item),
		});
	}
	if (item.type !== "plugin" || !item.blocked) nodes.push({
		kind: "item",
		id: "toggle",
		label: t(item.enabled ? "actions.disable" : "actions.enable"),
		iconClassName: item.enabled ? "icon-[solar--pause-circle-linear]" : "icon-[solar--play-circle-linear]",
		onSelect: () => model.toggle(item),
	});
	if (item.type !== "bundle") {
		nodes.push(
			{ kind: "separator", id: "remove-separator" },
			{
				kind: "item",
				id: "remove",
				label: t("actions.remove"),
				iconClassName: "icon-[solar--trash-bin-trash-linear]",
				danger: true,
				onSelect: () => model.uninstall(item),
			},
		);
	}
	return nodes;
}

function InstalledMoreMenu({ nodes }: { nodes: readonly ContextMenuNode[] }): JSX.Element {
	const { t } = useTranslation("abilities");
	return (
		<DropdownMenu>
			<DropdownMenuTrigger asChild>
				<Button variant="ghost" size="icon-sm" aria-label={t("actions.more")}>
					<span className="icon-[solar--menu-dots-bold] h-3.5 w-3.5" />
				</Button>
			</DropdownMenuTrigger>
			<DropdownMenuContent align="end" className="w-44">
				<ContextMenuNodes nodes={nodes} />
			</DropdownMenuContent>
		</DropdownMenu>
	);
}

/** 只比较 item：model 由页面以稳定代理传入，方法调用时总取最新值。 */
export const AbilityCard = memo(function AbilityCard({
	item,
	model,
}: {
	item: AbilityItem;
	model: AbilitiesModel;
}): JSX.Element {
	const { t } = useTranslation("abilities");
	const navigate = useNavigate();
	const { title, description } = useAbilityText()(item);

	// 只标「公开」里用户自己装的：内置能力已有「内建」，「个人」分区全是已安装的。
	const showInstalled = item.installed && !item.isBuiltin && isAbilityListedInDiscover(item);

	const openDetail = (): void => {
		void navigate({ to: "/abilities", search: { detail: item.id } });
	};

	// 只读能力没有可执行的操作，右侧留空即可，不用「锁」占位。
	const menuNodes =
		item.installed && !item.readonly && !item.busy
			? installedMenuNodes({ item, title, model, onOpenDetail: openDetail, t })
			: null;
	const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);

	return (
		<>
		<div
			onClick={openDetail}
			onContextMenu={(event) => {
				if (!menuNodes) return;
				event.preventDefault();
				setContextMenu({ x: event.clientX, y: event.clientY });
			}}
			onPointerEnter={() => void loadAbilityDetailView().catch(() => undefined)}
			onPointerDown={() => void loadAbilityDetailView().catch(() => undefined)}
			className={cn(
				"group relative flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2 transition-colors duration-200 hover:bg-accent/60 dark:hover:bg-accent/35",
				!item.enabled && item.installed && "opacity-75",
			)}
		>
			<AbilityIcon icon={item.icon} type={item.type} className="h-9 w-9 rounded-lg" iconClassName="h-[18px] w-[18px]" />
			<div className="min-w-0 flex-1">
				<div className="flex min-w-0 flex-wrap items-center gap-1.5">
					<h3 className="truncate text-[13px] font-semibold text-foreground">{title}</h3>
					{showInstalled && (
						<span className="inline-flex shrink-0 items-center rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-medium text-emerald-400">
							{t("status.installed")}
						</span>
					)}
					<AbilityStatusBadges item={item} />
				</div>
				{item.busy ? (
					<div className="mt-0.5 min-w-0 overflow-hidden text-[11px] leading-relaxed text-muted-foreground">
						<AbilityOperationStatus
							operation={item.operation}
							progress={item.operationProgress}
							className="max-w-full"
						/>
					</div>
				) : (
					<p className="mt-0.5 line-clamp-1 text-[11.5px] leading-relaxed text-muted-foreground/70">
						{description || t("card.noDescription")}
					</p>
				)}
			</div>
			{!item.busy && (
				<div className="shrink-0" onClick={(event) => event.stopPropagation()}>
					{menuNodes ? <InstalledMoreMenu nodes={menuNodes} /> : null}
					{item.installed ? null : (
						<Button
							variant="ghost"
							size="icon-sm"
							aria-label={t("actions.add")}
							title={t("actions.add")}
							className="rounded-lg border border-transparent bg-transparent text-muted-foreground/60 transition-colors hover:border-border hover:bg-muted hover:text-foreground"
							onClick={() => (item.type === "bundle" ? openDetail() : model.install(item))}
						>
							<span className="icon-[solar--add-linear] h-4 w-4" />
						</Button>
					)}
				</div>
			)}
		</div>
		{contextMenu && menuNodes
			? createPortal(
					<ContextMenuView {...contextMenu} items={menuNodes} onClose={() => setContextMenu(null)} />,
					document.body,
				)
			: null}
		</>
	);
}, (prev, next) => prev.item === next.item);
