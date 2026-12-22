import { useHeroOrnament } from "@shared/hooks/useHeroOrnament";
import { useState } from "react";
import { OrnamentSwitcher } from "./OrnamentSwitcher";
import { type HeroOrnamentSelection, ornamentFootprint } from "./ornament-layout";
import { ORNAMENT_COMPONENTS, type OrnamentProps } from "./ornament-registry";
import { PluginOrnament } from "./presets/PluginOrnament";

/**
 * 装饰件位：新会话页 hero 右下角、趴在输入框顶边上的那块挂饰。
 *
 * 这里只负责按选中的 id 取出实现，并接上右键切换；位置、尺寸、
 * 是否随页面宽度收起都由各装饰件自己决定（共用 `useOrnamentSlot`）。
 */
export function HeroOrnamentSlot(props: OrnamentProps): JSX.Element | null {
	const { ornament } = useHeroOrnament();
	const [switcherOpen, setSwitcherOpen] = useState(false);
	const footprint = ornamentFootprint(ornament);

	// 气泡开着时切到「无」不能连气泡一起卸掉，否则没法当场换回来。
	if (!footprint && !switcherOpen) return null;
	return (
		<OrnamentSwitcher footprint={footprint} onOpenChange={setSwitcherOpen} open={switcherOpen}>
			<OrnamentFigure {...props} ornament={ornament} />
		</OrnamentSwitcher>
	);
}

function OrnamentFigure({
	autoplay,
	mounted,
	ornament,
}: OrnamentProps & { readonly ornament: HeroOrnamentSelection }): JSX.Element | null {
	if (ornament.kind === "pending") return null;
	if (ornament.kind === "plugin") return <PluginOrnament mounted={mounted} ornament={ornament.item} />;
	const Ornament = ORNAMENT_COMPONENTS[ornament.id];

	if (!Ornament) return null;
	return <Ornament autoplay={autoplay} mounted={mounted} />;
}
