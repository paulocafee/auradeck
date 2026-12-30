import streamDeck from "@elgato/streamdeck";

import {
	BrightnessDialAction,
	FavoriteDialAction,
	HueDialAction,
	SaturationDialAction,
} from "../actions/color-dial-actions.js";
import { ApplyColorKeyAction, ApplyFavoriteKeyAction, SaveFavoriteKeyAction } from "../actions/color-key-actions.js";
import { ConnectionAction } from "../actions/connection-action.js";
import { FavoriteStore } from "../favorites/favorite-store.js";
import { AsusRestProvider } from "../rgb/asus-rest-provider.js";
import { SimulatedRgbProvider } from "../rgb/simulated-rgb-provider.js";
import { startAsusBridge } from "./asus-bridge-monitor.js";
import { RgbController } from "./rgb-controller.js";

/**
 * Configures and starts the AuraDeck Stream Deck plugin.
 */
export class AuraDeckPlugin {
	private readonly favorites = new FavoriteStore((favorites) => streamDeck.settings.setGlobalSettings({ favorites }));
	private readonly realProvider = new AsusRestProvider(undefined, undefined, (message) => {
		void streamDeck.logger.info(`ASUS REST: ${message}`);
	});
	private readonly rgbController = new RgbController(new SimulatedRgbProvider(), this.realProvider);

	/**
	 * Registers all actions before opening the Stream Deck connection.
	 * Real control is never acquired here; only the connection key does that.
	 */
	public start(): void {
		streamDeck.logger.setLevel("info");
		let lastOperation = "";
		this.rgbController.subscribe(() => {
			const operation = this.rgbController.snapshot.lastOperation;
			if (operation !== lastOperation) {
				lastOperation = operation;
				void streamDeck.logger.info(`RGB: ${operation}`);
			}
		});
		let lastState = this.rgbController.snapshot.state;
		this.rgbController.subscribe(() => {
			const state = this.rgbController.snapshot.state;
			if (state !== lastState) {
				void streamDeck.logger.info(`Provider REST: ${lastState} -> ${state}${state !== "connecting" && this.realProvider.acquisitionId ? ` tentativa=${this.realProvider.acquisitionId}` : ""}`);
				lastState = state;
			}
		});
		startAsusBridge((message) => void streamDeck.logger.info(message));
		for (const registered of [
			new ApplyColorKeyAction(this.rgbController),
			new ApplyFavoriteKeyAction(this.rgbController, this.favorites),
			new SaveFavoriteKeyAction(this.rgbController, this.favorites),
			new ConnectionAction(this.rgbController, this.realProvider),
			new HueDialAction(this.rgbController),
			new SaturationDialAction(this.rgbController),
			new BrightnessDialAction(this.rgbController),
			new FavoriteDialAction(this.rgbController, this.favorites),
		]) {
			streamDeck.actions.registerAction(registered);
		}

		void streamDeck
			.connect()
			.then(async () => this.favorites.load((await streamDeck.settings.getGlobalSettings()).favorites))
			.catch((error: unknown) => streamDeck.logger.error(`Falha ao iniciar: ${String(error)}`));
	}
}
