import streamDeck, {
	action,
	type DialDownEvent,
	type DialRotateEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { RgbController, RgbSnapshot } from "../controllers/rgb-controller.js";

type TestEncoderSettings = {
	hue?: number;
	saturation?: number;
	value?: number;
};

/**
 * Test encoder action that changes hue and applies it to the RGB provider.
 */
@action({ UUID: "com.auradeck.plugin.test-encoder" })
export class TestEncoderAction extends SingletonAction<TestEncoderSettings> {
	public constructor(private readonly rgbController: RgbController) {
		super();
	}

	public override async onDialDown(ev: DialDownEvent<TestEncoderSettings>): Promise<void> {
		try {
			const snapshot = await this.applyColor(ev.payload.settings, 0);
			await this.updateDial(ev, snapshot);
		} catch (error) {
			streamDeck.logger.error(`Unable to confirm encoder color: ${error instanceof Error ? error.message : String(error)}`);
			await ev.action.showAlert();
		}
	}

	public override async onDialRotate(ev: DialRotateEvent<TestEncoderSettings>): Promise<void> {
		try {
			const snapshot = await this.applyColor(ev.payload.settings, ev.payload.ticks);
			await this.updateDial(ev, snapshot);
		} catch (error) {
			streamDeck.logger.error(`Unable to rotate encoder color: ${error instanceof Error ? error.message : String(error)}`);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent<TestEncoderSettings>): Promise<void> {
		if (!ev.action.isDial()) {
			return;
		}

		const snapshot = await this.rgbController.read();
		await ev.action.setTitle(snapshot.hex);
		await ev.action.setFeedback({
			indicator: {
				range: { max: 360, min: 0 },
				value: snapshot.hsv.hue,
			},
			title: snapshot.hex,
			value: snapshot.hex,
		});
	}

	private async applyColor(settings: TestEncoderSettings, ticks: number): Promise<RgbSnapshot> {
		const hue = ((settings.hue ?? 270) + ticks * 5) % 360;
		return this.rgbController.applyHsv({
			hue: hue < 0 ? hue + 360 : hue,
			saturation: settings.saturation ?? 80,
			value: settings.value ?? 92,
		});
	}

	private async updateDial(
		ev: DialDownEvent<TestEncoderSettings> | DialRotateEvent<TestEncoderSettings>,
		snapshot: RgbSnapshot,
	): Promise<void> {
		await ev.action.setSettings({
			...ev.payload.settings,
			hue: snapshot.hsv.hue,
			saturation: snapshot.hsv.saturation,
			value: snapshot.hsv.value,
		});
		await ev.action.setTitle(snapshot.hex);
		await ev.action.setFeedback({
			indicator: {
				range: { max: 360, min: 0 },
				value: snapshot.hsv.hue,
			},
			title: snapshot.hex,
			value: snapshot.simulated ? `${snapshot.hex} SIM` : snapshot.hex,
		});
	}
}
