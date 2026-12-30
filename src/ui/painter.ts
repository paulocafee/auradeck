// Elgato asks for at most 10 updates per second.
const INTERVAL_MS = 100;

type Slot = { busy: boolean; last: string | undefined; next: (() => string) | undefined };

/**
 * Sends drawings to Stream Deck at a steady pace: fast turns collapse into the newest drawing
 * and an unchanged one is not sent again.
 */
export class Painter {
	private readonly slots = new Map<string, Slot>();

	public constructor(
		private readonly onError: (error: unknown) => void,
		private readonly intervalMs = INTERVAL_MS,
	) {}

	/**
	 * Stops drawing an action that left the screen.
	 * @param id Action identifier.
	 */
	public forget(id: string): void {
		this.slots.delete(id);
	}

	/**
	 * Draws now, or as soon as the previous drawing is due.
	 * @param id Action identifier.
	 * @param render Creates the drawing from the state at that moment.
	 * @param send Delivers it.
	 */
	public paint(id: string, render: () => string, send: (drawing: string) => Promise<void>): void {
		const slot = this.slots.get(id) ?? { busy: false, last: undefined, next: undefined };
		this.slots.set(id, slot);
		slot.next = render;
		if (!slot.busy) {
			void this.drain(id, slot, send);
		}
	}

	private async drain(id: string, slot: Slot, send: (drawing: string) => Promise<void>): Promise<void> {
		slot.busy = true;
		while (slot.next && this.slots.get(id) === slot) {
			const render = slot.next;
			slot.next = undefined;
			try {
				const drawing = render();
				if (drawing === slot.last) continue;
				await send(drawing);
				slot.last = drawing;
			} catch (error) {
				this.onError(error);
			}
			await new Promise((resolve) => setTimeout(resolve, this.intervalMs));
		}
		slot.busy = false;
	}
}
