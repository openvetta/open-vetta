import { Dialog } from "radix-ui";
import { type ComponentProps, type ReactNode, useRef } from "react";

type ContentProps = ComponentProps<typeof Dialog.Content>;

export function StageDialogContent({
	artwork,
	children,
	onOpenAutoFocus,
	onCloseAutoFocus,
}: {
	artwork: ReactNode;
	/** Caption column beside the artwork; leave it out to let the artwork stand alone. */
	children?: ReactNode;
	/**
	 * Call `preventDefault()` to keep focus off the first control when the stage opens.
	 * Focus then lands on the stage itself, so it never stays on the opener outside the modal.
	 */
	onOpenAutoFocus?: ContentProps["onOpenAutoFocus"];
	/** Needed when the dialog is opened without a `Dialog.Trigger`, so focus can return to the opener. */
	onCloseAutoFocus?: ContentProps["onCloseAutoFocus"];
}) {
	const contentRef = useRef<HTMLDivElement>(null);
	return (
		<Dialog.Portal>
			<Dialog.Overlay
				data-slot="dialog-overlay"
				className="no-drag fixed inset-0 z-50 bg-background/80 backdrop-blur-md"
			/>
			<Dialog.Content
				data-slot="dialog-stage"
				ref={contentRef}
				onOpenAutoFocus={(event) => {
					onOpenAutoFocus?.(event);
					// Radix skips its own container fallback once the event is cancelled.
					if (event.defaultPrevented) contentRef.current?.focus({ preventScroll: true });
				}}
				onCloseAutoFocus={onCloseAutoFocus}
				className="no-drag fixed inset-0 z-50 overflow-y-auto outline-none"
			>
				<Dialog.Close asChild>
					<button type="button" tabIndex={-1} aria-hidden="true" className="fixed inset-0 cursor-default" />
				</Dialog.Close>
				<div className="pointer-events-none relative flex min-h-full items-center justify-center px-8 py-10">
					<div className="flex max-w-full flex-wrap items-start justify-center gap-x-10 gap-y-6">
						<div className="pointer-events-auto min-w-0 max-w-full">{artwork}</div>
						{children ? (
							<div className="pointer-events-auto flex w-[240px] max-w-full flex-col pt-1">{children}</div>
						) : null}
					</div>
				</div>
			</Dialog.Content>
		</Dialog.Portal>
	);
}
