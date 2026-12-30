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
import type { ServiceStatus } from "./asus-bridge-client.js";
import { BridgeMonitor } from "./bridge-monitor.js";
import { RgbController } from "./rgb-controller.js";
import { type GlobalSettings, SettingsStore } from "./settings-store.js";

const SERVICE_CHECK_MS = 10_000;
const SAVE_COLOR_MS = 1000;
const SIMULATED = process.env.AURADECK_PROVIDER === "simulation";

/**
 * Configures and starts the AuraDeck Stream Deck plugin.
 */
export class AuraDeckPlugin {
	private readonly asus = new AsusRestProvider(undefined, undefined, (message) => this.log(`ASUS REST: ${message}`));
	private readonly bridge = new BridgeMonitor((message) => this.log(message));
	private readonly favorites = new FavoriteStore((favorites) => this.settings.update({ favorites }));
	private readonly rgb = new RgbController(SIMULATED ? new SimulatedRgbProvider() : this.asus, {
		log: (message): void => this.log(message),
		...(SIMULATED ? {} : { readService: (): Promise<ServiceStatus | undefined> => this.bridge.readGameService() }),
	});
	private readonly settings = new SettingsStore(
		(): Promise<GlobalSettings> => streamDeck.settings.getGlobalSettings(),
		(settings): Promise<void> => streamDeck.settings.setGlobalSettings(settings as Parameters<typeof streamDeck.settings.setGlobalSettings>[0]),
	);

	/**
	 * Registers all actions before opening the Stream Deck connection.
	 * Real control is never acquired here; only the connection key does that.
	 */
	public start(): void {
		streamDeck.logger.setLevel("info");
		this.log(`Provider: ${SIMULATED ? "simulação" : "ASUS Aura"}`);
		this.bridge.start();
		for (const registered of [
			new ApplyColorKeyAction(this.rgb),
			new ApplyFavoriteKeyAction(this.rgb, this.favorites),
			new SaveFavoriteKeyAction(this.rgb, this.favorites),
			new ConnectionAction(this.rgb, this.asus, this.bridge, this.settings),
			new HueDialAction(this.rgb),
			new SaturationDialAction(this.rgb),
			new BrightnessDialAction(this.rgb),
			new FavoriteDialAction(this.rgb, this.favorites),
		]) {
			streamDeck.actions.registerAction(registered);
		}
		void this.initialize().catch((error: unknown) => streamDeck.logger.error(`Falha ao iniciar: ${String(error)}`));
	}

	private async initialize(): Promise<void> {
		await streamDeck.connect();
		const stored = this.settings.load();
		await this.favorites.restore(stored.then(({ favorites }) => favorites));
		const { color, includeHeaders } = await stored;
		this.asus.includeHeaders = includeHeaders === true;
		this.rgb.restore(color);
		this.saveColorOnChange();
		setInterval(() => void this.rgb.checkService(), SERVICE_CHECK_MS);
	}

	private log(message: string): void {
		streamDeck.logger.info(message);
	}

	private saveColorOnChange(): void {
		let saved = this.rgb.snapshot.hsv;
		let timer: ReturnType<typeof setTimeout> | undefined;
		this.rgb.subscribe(() => {
			if (this.rgb.snapshot.hsv === saved) return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				saved = this.rgb.snapshot.hsv;
				this.settings.update({ color: saved }).catch((error: unknown) => streamDeck.logger.warn(`Cor não salva: ${String(error)}`));
			}, SAVE_COLOR_MS);
		});
	}
}
