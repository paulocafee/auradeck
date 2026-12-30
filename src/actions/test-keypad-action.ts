import streamDeck, {
	action,
	type KeyDownEvent,
	SingletonAction,
	type WillAppearEvent,
} from "@elgato/streamdeck";

import type { RgbController } from "../controllers/rgb-controller.js";
import { nextFavorite } from "../favorites/favorite-colors.js";

type TestKeypadSettings = {
	favoriteIndex?: number;
};

/**
 * Test keypad action that cycles through simulated favorite colors.
 */
@action({ UUID: "com.auradeck.plugin.test-keypad" })
export class TestKeypadAction extends SingletonAction<TestKeypadSettings> {
	public constructor(private readonly rgbController: RgbController) {
		super();
	}

	public override async onKeyDown(ev: KeyDownEvent<TestKeypadSettings>): Promise<void> {
		const { favorite, index } = nextFavorite(ev.payload.settings.favoriteIndex ?? -1);

		try {
			const snapshot = await this.rgbController.applyRgb(favorite.color);
			await ev.action.setSettings({ ...ev.payload.settings, favoriteIndex: index });
			await ev.action.setTitle(snapshot.hex);
			await ev.action.showOk();
		} catch (error) {
			streamDeck.logger.error(`Unable to apply favorite color: ${error instanceof Error ? error.message : String(error)}`);
			await ev.action.showAlert();
		}
	}

	public override async onWillAppear(ev: WillAppearEvent<TestKeypadSettings>): Promise<void> {
		if (!ev.action.isKey()) {
			return;
		}

		const snapshot = await this.rgbController.read();
		await ev.action.setTitle(snapshot.hex);
	}
}
