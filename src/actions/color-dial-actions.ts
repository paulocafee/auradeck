import {
	action,
	type DialAction,
	type DialDownEvent,
	type DialRotateEvent,
	type DidReceiveSettingsEvent,
	SingletonAction,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";

import { logError } from "../controllers/diagnostic-log.js";
import type { RgbController } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";
import { Painter } from "../ui/painter.js";
import { describeColor, renderDial, renderFavorites } from "../ui/render.js";
import { type HsvColor, rgbToHex } from "../utils/color.js";

export type DialSettings = { step?: number };

const DEFAULT_STEP = 5;

/**
 * Reads the step chosen in the panel.
 * @param settings Settings of one dial.
 * @param maximum Largest useful step.
 * @returns A whole number from 1 to the maximum.
 */
export function readStep(settings: DialSettings, maximum: number): number {
	const step = Math.round(Number(settings.step ?? DEFAULT_STEP));
	return Number.isFinite(step) ? Math.min(maximum, Math.max(1, step)) : DEFAULT_STEP;
}

/**
 * A Stream Deck + dial that draws its whole segment of the touch strip.
 */
abstract class SharedDialAction extends SingletonAction<DialSettings> {
	private readonly painter = new Painter(logError);
	private readonly settings = new Map<string, DialSettings>();

	public constructor(protected readonly rgb: RgbController) {
		super();
		rgb.subscribe(() => this.repaint());
	}

	public override async onDialDown(ev: DialDownEvent<DialSettings>): Promise<void> {
		try {
			if (!(await this.press())) await ev.action.showAlert();
		} catch (error) {
			logError(error);
			await ev.action.showAlert();
		}
	}

	/**
	 * Rotation never alerts per tick: a failure shows once, in the drawing.
	 * @param ev Rotation event.
	 */
	public override onDialRotate(ev: DialRotateEvent<DialSettings>): void {
		this.rotate(ev.payload.ticks, ev.payload.settings);
	}

	public override onDidReceiveSettings(ev: DidReceiveSettingsEvent<DialSettings>): void {
		this.settings.set(ev.action.id, ev.payload.settings);
		this.repaint();
	}

	public override onWillAppear(ev: WillAppearEvent<DialSettings>): void {
		if (ev.action.isDial()) {
			this.settings.set(ev.action.id, ev.payload.settings);
			this.painter.forget(ev.action.id);
			this.paint(ev.action);
		}
	}

	public override onWillDisappear(ev: WillDisappearEvent<DialSettings>): void {
		this.painter.forget(ev.action.id);
		this.settings.delete(ev.action.id);
	}

	protected abstract draw(settings: DialSettings): string;

	protected abstract press(): Promise<boolean>;

	protected abstract rotate(ticks: number, settings: DialSettings): void;

	protected repaint(): void {
		for (const visible of this.actions) {
			if (visible.isDial()) this.paint(visible);
		}
	}

	private paint(dial: DialAction<DialSettings>): void {
		this.painter.paint(dial.id, () => this.draw(this.settings.get(dial.id) ?? {}), (canvas) => dial.setFeedback({ canvas }));
	}
}

abstract class ChannelDialAction extends SharedDialAction {
	protected abstract readonly channel: keyof HsvColor;
	protected abstract readonly label: string;
	protected readonly maximum: number = 100;

	protected draw(settings: DialSettings): string {
		return renderDial({ channel: this.channel, label: this.label, snapshot: this.rgb.snapshot, step: readStep(settings, this.maximum) });
	}

	protected press(): Promise<boolean> {
		return this.rgb.apply();
	}

	protected rotate(ticks: number, settings: DialSettings): void {
		void this.rgb.adjust(this.channel, ticks * readStep(settings, this.maximum));
	}
}

// The UUID predates the other dials; changing it would drop the action from existing profiles.
@action({ UUID: "com.auradeck.plugin.test-encoder" })
export class HueDialAction extends ChannelDialAction {
	protected readonly channel = "hue";
	protected readonly label = "MATIZ";
	protected override readonly maximum = 180;
}

@action({ UUID: "com.auradeck.plugin.saturation" })
export class SaturationDialAction extends ChannelDialAction {
	protected readonly channel = "saturation";
	protected readonly label = "SATURAÇÃO";
}

@action({ UUID: "com.auradeck.plugin.brightness" })
export class BrightnessDialAction extends ChannelDialAction {
	protected readonly channel = "value";
	protected readonly label = "BRILHO";
}

/**
 * Rotation browses; pressing applies the selected favorite. Rotation also applies it when live is on.
 */
@action({ UUID: "com.auradeck.plugin.favorites" })
export class FavoriteDialAction extends SharedDialAction {
	public constructor(
		rgb: RgbController,
		private readonly favorites: FavoriteStore,
	) {
		super(rgb);
		favorites.subscribe(() => this.repaint());
	}

	protected draw(): string {
		const { all, current, index } = this.favorites;
		return renderFavorites({
			hexes: all.map(({ color }) => rgbToHex(color)),
			index,
			name: current.name,
			status: describeColor(this.rgb.snapshot, rgbToHex(current.color)),
		});
	}

	protected press(): Promise<boolean> {
		return this.rgb.applyRgb(this.favorites.current.color);
	}

	protected rotate(ticks: number): void {
		const { color } = this.favorites.move(ticks);
		if (this.rgb.live) {
			void this.rgb.show(color);
		}
	}
}
