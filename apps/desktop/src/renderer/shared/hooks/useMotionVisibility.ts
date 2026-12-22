import { type RefObject, useEffect, useState } from "react";

const isWindowActive = () => document.visibilityState === "visible" && document.hasFocus();

/** The window is in front: swarm animations stop while it is not, like every looping animation. */
export function useWindowActive(): boolean {
	const [active, setActive] = useState(isWindowActive);
	useEffect(() => {
		const sync = () => setActive(isWindowActive());
		window.addEventListener("focus", sync);
		window.addEventListener("blur", sync);
		document.addEventListener("visibilitychange", sync);
		sync();
		return () => {
			window.removeEventListener("focus", sync);
			window.removeEventListener("blur", sync);
			document.removeEventListener("visibilitychange", sync);
		};
	}, []);
	return active;
}

/** Whether the element is on screen; without IntersectionObserver it counts as visible. */
export function useInViewport(ref: RefObject<Element | null>): boolean {
	const [visible, setVisible] = useState(true);
	useEffect(() => {
		const element = ref.current;
		if (!element || typeof IntersectionObserver === "undefined") return;
		const observer = new IntersectionObserver((entries) => setVisible(entries.some((entry) => entry.isIntersecting)));
		observer.observe(element);
		return () => observer.disconnect();
	}, [ref]);
	return visible;
}
