import streamDeck, {
	action,
	type DialDownEvent,
	type DialRotateEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { ConnectionState, RgbController, RgbSnapshot } from "../controllers/rgb-controller.js";
import type { FavoriteStore } from "../favorites/favorite-store.js";
import type { HsvColor } from "../utils/color.js";
import { rgbToHex } from "../utils/color.js";

export const STATE_LABELS: Record<ConnectionState, string> = {
	acquisitionError: "ERRO SDK",
	communicationError: "ERRO COM.",
	connected: "ASUS",
	connecting: "CONECTANDO",
	disconnected: "DESCONECT.",
	serviceUnavailable: "SERV. OFF",
	unknown: "INCERTO",
};

/**
 * Describes the session without ever presenting a simulation as hardware.
 * @param snapshot Current state.
 * @returns Short label.
 */
export function describeState(snapshot: RgbSnapshot): string {
	const { accepted, sending, simulated, state } = snapshot;
	if (simulated) return "SIMULAÇÃO";
	if (state !== "connected") return STATE_LABELS[state];
	return sending ? "ENVIANDO" : accepted ? "ACEITO" : "ADQUIRIDO";
}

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
		try {
			if (!(await this.press())) await ev.action.showAlert();
		} catch (error) {
			streamDeck.logger.error(String(error));
			await ev.action.showAlert();
		}
	}

	/**
	 * Rotation never alerts per tick: a failed command shows once, in the labels and the connection key.
	 * @param ev Rotation event.
	 */
	public override async onDialRotate(ev: DialRotateEvent): Promise<void> {
		this.rotate(ev.payload.ticks);
	}

	public override async onWillAppear(ev: WillAppearEvent): Promise<void> {
		if (ev.action.isDial()) {
			await this.paint(ev.action);
		}
	}

	protected abstract feedback(snapshot: RgbSnapshot): Feedback;

	protected abstract rotate(ticks: number): void;

	protected press(): Promise<boolean> {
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
}

abstract class ChannelDialAction extends SharedDialAction {
	protected abstract readonly channel: keyof HsvColor;
	protected abstract readonly step: number;

	protected rotate(ticks: number): void {
		void this.rgb.adjust(this.channel, ticks * this.step);
	}
}

// The UUID predates the other dials; changing it would drop the action from existing profiles.
@action({ UUID: "com.auradeck.plugin.test-encoder" })
export class HueDialAction extends ChannelDialAction {
	protected readonly channel = "hue";
	protected readonly step = 5;

	protected feedback(snapshot: RgbSnapshot): Feedback {
		const { hsv } = snapshot;
		return {
			title: `Matiz · ${describeState(snapshot)}`,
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

	protected override press(): Promise<boolean> {
		return this.rgb.applyRgb(this.favorites.current.color);
	}

	protected rotate(ticks: number): void {
		this.favorites.move(ticks);
	}
}
