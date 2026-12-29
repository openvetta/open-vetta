import { Dialog } from "radix-ui";
import { type ComponentProps, type PointerEvent, type ReactNode, type SyntheticEvent, useRef } from "react";

type ContentProps = ComponentProps<typeof Dialog.Content>;

/** An icon entry in the stage's top-right corner, left of the close button. */
export interface StageToolbarAction {
	readonly key: string;
	/** Iconify class, e.g. `icon-[solar--settings-linear]`. */
	readonly icon: string;
	/** Tooltip and accessible name; pass localized text. */
	readonly label: string;
	readonly onClick: () => void;
}

export interface StageDialogContentProps {
	/**
	 * The main content. Its own area keeps clicks to itself; put `data-stage-backdrop` on a layout
	 * container such as a card grid to make the gaps between its children close the stage too.
	 */
	artwork: ReactNode;
	/** Caption column beside the artwork; leave it out to let the artwork stand alone. */
	children?: ReactNode;
	/**
	 * Accessible name of the round close button in the top-right corner of the window.
	 * Leave it out when the caption column already offers a way to close.
	 */
	closeLabel?: string;
	/**
	 * Whether clicking the backdrop closes the stage. Set false when the stage requires
	 * an explicit action, such as a launch tip that only leaves through its own buttons.
	 */
	dismissOnBackdrop?: boolean;
	/** Caption column alignment beside the artwork: top (default) or vertically centered. */
	captionAlign?: "start" | "center";
	/**
	 * Round icon entries in the top-right corner, left of the close button, in the given order:
	 * shortcuts that leave the stage, such as opening settings. Keep it to two or three.
	 */
	toolbar?: readonly StageToolbarAction[];
	/**
	 * Call `preventDefault()` to keep focus off the first control when the stage opens.
	 * Focus then lands on the stage itself, so it never stays on the opener outside the modal,
	 * unless the handler has already moved focus to a control inside the stage.
	 */
	onOpenAutoFocus?: ContentProps["onOpenAutoFocus"];
	/** Needed when the dialog is opened without a `Dialog.Trigger`, so focus can return to the opener. */
	onCloseAutoFocus?: ContentProps["onCloseAutoFocus"];
}

/** True when the event landed on empty stage space inside the artwork, not on anything the artwork draws. */
function isOnBackdrop(event: SyntheticEvent<HTMLElement>): boolean {
	const { currentTarget, target } = event;
	// Events of dialogs opened from the artwork bubble through React but live outside this DOM subtree.
	if (!(target instanceof HTMLElement) || !currentTarget.contains(target)) return false;
	return target === currentTarget || target.hasAttribute("data-stage-backdrop");
}

/**
 * Full-window stage for one piece of artwork: no card, just a blurred backdrop that closes on click.
 * Render it inside a Dialog root, and give it a Dialog title and description (visually hidden is fine).
 */
export function StageDialogContent({
	artwork,
	children,
	closeLabel,
	dismissOnBackdrop = true,
	captionAlign = "start",
	toolbar = [],
	onOpenAutoFocus,
	onCloseAutoFocus,
}: StageDialogContentProps) {
	const contentRef = useRef<HTMLDivElement>(null);
	const backdropRef = useRef<HTMLButtonElement>(null);
	// A drag that starts on a card and ends in a gap also clicks the gap, so the press has to start there too.
	const pressedBackdrop = useRef(false);
	return (
		<Dialog.Portal>
			<Dialog.Overlay
				data-slot="stage-dialog-overlay"
				className="no-drag fixed inset-0 z-50 bg-background/80 backdrop-blur-md"
			/>
			<Dialog.Content
				data-slot="dialog-stage"
				ref={contentRef}
				onOpenAutoFocus={(event) => {
					onOpenAutoFocus?.(event);
					// Radix skips its own container fallback once the event is cancelled.
					const content = contentRef.current;
					if (event.defaultPrevented && !content?.contains(document.activeElement))
						content?.focus({ preventScroll: true });
				}}
				onCloseAutoFocus={onCloseAutoFocus}
				className="no-drag fixed inset-0 z-50 overflow-y-auto outline-none"
			>
				{dismissOnBackdrop ? (
					<Dialog.Close asChild>
						<button
							ref={backdropRef}
							type="button"
							tabIndex={-1}
							aria-hidden="true"
							className="fixed inset-0 cursor-default"
						/>
					</Dialog.Close>
				) : null}
				<div className="pointer-events-none relative flex min-h-full items-center justify-center px-8 py-10">
					<div
						className={`flex max-w-full flex-wrap justify-center gap-x-10 gap-y-6 ${
							captionAlign === "center" ? "items-center" : "items-start"
						}`}
					>
						<div
							className="pointer-events-auto min-w-0 max-w-full"
							onPointerDown={(event: PointerEvent<HTMLDivElement>) => {
								pressedBackdrop.current = isOnBackdrop(event);
							}}
							onClick={(event) => {
								if (pressedBackdrop.current && isOnBackdrop(event)) backdropRef.current?.click();
								pressedBackdrop.current = false;
							}}
						>
							{artwork}
						</div>
						{children ? (
							<div
								className={`pointer-events-auto flex w-[240px] max-w-full flex-col ${
									captionAlign === "start" ? "pt-1" : ""
								}`}
							>
								{children}
							</div>
						) : null}
					</div>
				</div>
				{/* 48px from the top: clears the Windows caption buttons in the same corner. */}
				{closeLabel || toolbar.length > 0 ? (
					<div className="fixed top-12 right-6 flex items-center gap-2">
						{toolbar.map((action) => (
							<button
								key={action.key}
								type="button"
								title={action.label}
								aria-label={action.label}
								onClick={action.onClick}
								// Quieter than the close button: same size and shape, but a muted fill in both themes.
								className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-foreground outline-none transition-[transform,background-color] hover:scale-105 hover:bg-accent active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:bg-white/10 dark:hover:bg-white/20"
							>
								<span aria-hidden className={`${action.icon} h-[18px] w-[18px]`} />
							</button>
						))}
						{closeLabel ? (
							<Dialog.Close asChild>
								<button
									type="button"
									title={closeLabel}
									aria-label={closeLabel}
									// 浅色舞台本身就亮，白底加投影只剩一团灰影；浅色用实色灰底，深色仍是白底黑叉。
									className="flex h-9 w-9 items-center justify-center rounded-full bg-muted text-foreground outline-none transition-[transform,background-color] hover:scale-105 hover:bg-accent active:scale-95 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background dark:bg-white dark:text-black dark:shadow-md dark:hover:bg-white"
								>
									<span aria-hidden className="icon-[mdi--close] h-5 w-5" />
								</button>
							</Dialog.Close>
						) : null}
					</div>
				) : null}
			</Dialog.Content>
		</Dialog.Portal>
	);
}
