import streamDeck from "@elgato/streamdeck";

import { TestEncoderAction } from "../actions/test-encoder-action.js";
import { TestKeypadAction } from "../actions/test-keypad-action.js";
import { SimulatedRgbProvider } from "../rgb/simulated-rgb-provider.js";
import { RgbController } from "./rgb-controller.js";

/**
 * Configures and starts the AuraDeck Stream Deck plugin.
 */
export class AuraDeckPlugin {
	private readonly rgbController = new RgbController(new SimulatedRgbProvider());

	/**
	 * Registers all actions before opening the Stream Deck connection.
	 */
	public start(): void {
		streamDeck.logger.setLevel("trace");
		streamDeck.actions.registerAction(new TestKeypadAction(this.rgbController));
		streamDeck.actions.registerAction(new TestEncoderAction(this.rgbController));
		streamDeck.connect();
	}
}
