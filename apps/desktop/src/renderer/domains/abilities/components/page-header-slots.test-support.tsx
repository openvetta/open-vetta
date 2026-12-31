import { pageHeaderLeftSlotAtom, pageHeaderRightSlotAtom } from "@shared/store/ui-atoms";
import { useAtomValue } from "jotai";

/** 顶栏在应用外壳里，测试时把页面放进去的内容画出来。 */
export function PageHeaderSlots(): JSX.Element {
	return (
		<header>
			{useAtomValue(pageHeaderLeftSlotAtom)}
			{useAtomValue(pageHeaderRightSlotAtom)}
		</header>
	);
}
