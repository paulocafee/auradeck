import streamDeck, {
	action,
	type DialDownEvent,
	type DialRotateEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { ProviderState, RgbController, RgbSnapshot } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";
import type { HsvColor } from "../utils/color.js";
import { rgbToHex } from "../utils/color.js";

export const STATE_LABELS: Record<ProviderState, string> = {
	connecting: "CONECTANDO",
	error: "FALHA · SIM",
	real: "ASUS · ACEITO",
	simulation: "SIM",
};

type Feedback = { indicator: number; title: string; value: string };

/**
 * A Stream Deck + dial whose touch strip segment shows part of the shared state.
 */
abstract class SharedDialAction extends SingletonAction {
	public constructor(protected readonly rgb: RgbController) {
		super();
		rgb.subscribe(() => this.repaint());
	}

	public override async onDialDown(ev: DialDownEvent): Promise<void> {
		await this.run(ev.action, () => this.press());
	}

	public override async onDialRotate(ev: DialRotateEvent): Promise<void> {
		await this.run(ev.action, () => this.rotate(ev.payload.ticks));
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isDial()) {
			await this.paint(ev.action);
		}
	}

	protected abstract feedback(snapshot: RgbSnapshot): Feedback;

	protected abstract rotate(ticks: number): Promise<unknown>;

	protected async press(): Promise<unknown> {
		return this.rgb.apply();
	}

	protected repaint(): void {
		for (const visible of this.actions) {
			if (visible.isDial()) {
				void this.paint(visible).catch((error: unknown) => streamDeck.logger.warn(String(error)));
			}
		}
	}

	private async paint(dial: DialDownEvent["action"]): Promise<void> {
		await dial.setFeedback(this.feedback(this.rgb.snapshot));
	}

	private async run(dial: DialDownEvent["action"], operation: () => Promise<unknown>): Promise<void> {
		try {
			await operation();
		} catch (error) {
			streamDeck.logger.error(error instanceof Error ? error.message : String(error));
			await dial.showAlert();
		}
	}
}

abstract class ChannelDialAction extends SharedDialAction {
	protected abstract readonly channel: keyof HsvColor;
	protected abstract readonly step: number;

	protected rotate(ticks: number): Promise<RgbSnapshot> {
		return this.rgb.adjust(this.channel, ticks * this.step);
	}
}

// The UUID predates the other dials; changing it would drop the action from existing profiles.
@action({ UUID: "com.auradeck.plugin.test-encoder" })
export class HueDialAction extends ChannelDialAction {
	protected readonly channel = "hue";
	protected readonly step = 5;

	protected feedback({ accepted, hsv, sending, state }: RgbSnapshot): Feedback {
		return {
			title: `Matiz · ${state === "real" && !accepted ? (sending ? "ENVIANDO" : "ADQUIRIDO") : STATE_LABELS[state]}`,
			value: `${Math.round(hsv.hue) % 360}°`,
			indicator: (hsv.hue / 360) * 100,
		};
	}
}

@action({ UUID: "com.auradeck.plugin.saturation" })
export class SaturationDialAction extends ChannelDialAction {
	protected readonly channel = "saturation";
	protected readonly step = 2;

	protected feedback({ hex, hsv }: RgbSnapshot): Feedback {
		return { title: `Sat · ${hex}`, value: `${Math.round(hsv.saturation)}%`, indicator: hsv.saturation };
	}
}

@action({ UUID: "com.auradeck.plugin.brightness" })
export class BrightnessDialAction extends ChannelDialAction {
	protected readonly channel = "value";
	protected readonly step = 2;

	protected feedback({ hsv, rgb }: RgbSnapshot): Feedback {
		return {
			title: `RGB ${rgb.red} ${rgb.green} ${rgb.blue}`,
			value: `${Math.round(hsv.value)}%`,
			indicator: hsv.value,
		};
	}
}

/**
 * Rotation browses without applying; pressing applies the selected favorite.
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

	protected feedback(): Feedback {
		const { current, index, all } = this.favorites;
		return {
			title: `Favorito ${index + 1}/${all.length}`,
			value: current.name.startsWith("#") ? current.name : `${current.name} ${rgbToHex(current.color)}`,
			indicator: ((index + 1) / all.length) * 100,
		};
	}

	protected override press(): Promise<RgbSnapshot> {
		return this.rgb.applyRgb(this.favorites.current.color);
	}

	protected async rotate(ticks: number): Promise<void> {
		this.favorites.move(ticks);
	}
}
