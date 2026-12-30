import { stat } from "node:fs/promises";
import { uptime } from "node:os";
import { join } from "node:path";

import streamDeck from "@elgato/streamdeck";

import {
	BrightnessDialAction,
	FavoriteDialAction,
	HueDialAction,
	SaturationDialAction,
} from "../actions/color-dial-actions.js";
import {
	ApplyFavoriteKeyAction,
	FixedColorKeyAction,
	SaveFavoriteKeyAction,
} from "../actions/color-key-actions.js";
import { renameStarters } from "../favorites/favorite-colors.js";
import { FavoriteStore } from "../favorites/favorite-store.js";
import { AsusRestProvider, probeAsusRest } from "../rgb/asus-rest-provider.js";
import { SimulatedRgbProvider } from "../rgb/simulated-rgb-provider.js";
import type { ServiceStatus } from "./asus-bridge-client.js";
import { AutoConnect } from "./auto-connect.js";
import { BridgeMonitor } from "./bridge-monitor.js";
import { ColorFile } from "./color-file.js";
import { logError, logInfo, startFileLog } from "./diagnostic-log.js";
import { Panel } from "./panel.js";
import { RgbController } from "./rgb-controller.js";
import { SettingsBackup } from "./settings-backup.js";
import { restartGameService } from "./service-restart.js";
import { type GlobalSettings, SettingsStore } from "./settings-store.js";

// Right after Windows starts, ASUS may still be detecting the components.
const BOOT_SETTLE_S = 60;
// Checked every 10 s, so the session is never idle for more than about 40 s.
const KEEP_ALIVE_MS = 30_000;
const ARMOURY_FILE = join(process.env["ProgramFiles(x86)"] ?? "C:\\Program Files (x86)", "LightingService", "script", "LastScript.xml");
const SERVICE_CHECK_MS = 10_000;
const SAVE_COLOR_MS = 1000;
const FAVORITES_VERSION = 3;
// Same format, with the starter colors possibly named in Portuguese.
const UNTRANSLATED_VERSION = 2;
const SIMULATED = process.env.AURADECK_PROVIDER === "simulation";

/**
 * Configures and starts the AuraDeck Stream Deck plugin.
 */
export class AuraDeckPlugin {
	private acceptedAt = 0;
	private readonly asus = new AsusRestProvider(undefined, undefined, (message) => logInfo(`ASUS REST: ${message}`));
	private readonly backup = new SettingsBackup((error) => logError(`Settings backup: ${String(error)}`));
	private readonly bridge = new BridgeMonitor(logInfo);
	private readonly colorFile = new ColorFile(undefined, (error) => logError(`Color file not written: ${String(error)}`));
	private readonly favorites = new FavoriteStore((favorites) => this.settings.update({ favorites }));
	private readonly rgb = new RgbController(SIMULATED ? new SimulatedRgbProvider() : this.asus, {
		log: logInfo,
		...(SIMULATED ? {} : {
			onAccepted: (color): void => {
				this.acceptedAt = Date.now();
				void this.colorFile.publish(color);
				this.session.authorize().catch((error: unknown) => logError(`Authorization not saved: ${String(error)}`));
			},
			onNormalTime: (commandMs): void => {
				this.settings.update({ commandMs }).catch((error: unknown) => logError(`Command time not saved: ${String(error)}`));
			},
			readService: (): Promise<ServiceStatus | undefined> => this.bridge.readGameService(),
			restartService: (): Promise<boolean> => restartGameService(probeAsusRest),
		}),
	});
	private services: string | undefined;
	private readonly session = new AutoConnect(
		this.rgb,
		probeAsusRest,
		(autoConnect): Promise<void> => this.settings.update({ autoConnect }),
	);
	private readonly settings = new SettingsStore(
		async (): Promise<GlobalSettings> => this.backup.complete(await streamDeck.settings.getGlobalSettings()),
		async (settings): Promise<void> => {
			await streamDeck.settings.setGlobalSettings(settings as Parameters<typeof streamDeck.settings.setGlobalSettings>[0]);
			await this.backup.save(settings);
		},
	);

	/**
	 * Registers all actions before opening the Stream Deck connection.
	 * Control is acquired without a press only if the user applied a color in an earlier run.
	 */
	public start(): void {
		streamDeck.logger.setLevel("info");
		startFileLog();
		logInfo(`AuraDeck started. Provider: ${SIMULATED ? "simulation" : "ASUS Aura"}`);
		this.bridge.start();
		for (const registered of [
			new FixedColorKeyAction(this.rgb),
			new ApplyFavoriteKeyAction(this.rgb, this.favorites),
			new SaveFavoriteKeyAction(this.rgb, this.favorites),
			new HueDialAction(this.rgb),
			new SaturationDialAction(this.rgb),
			new BrightnessDialAction(this.rgb),
			new FavoriteDialAction(this.rgb, this.favorites),
		]) {
			streamDeck.actions.registerAction(registered);
		}
		const panel = new Panel(this.rgb, this.favorites, this.settings);
		streamDeck.ui.onSendToPlugin((ev) => {
			void panel.handle(ev.payload)
				.then((message) => message && streamDeck.ui.sendToPropertyInspector(message))
				.catch(logError);
		});
		void this.initialize().catch((error: unknown) => logError(`Failed to start: ${String(error)}`));
	}

	// Repeating a color would undo a newer choice made in Armoury Crate.
	private async armouryChangedLast(): Promise<boolean> {
		const modified = await stat(ARMOURY_FILE).then(({ mtimeMs }) => mtimeMs, () => 0);
		return modified > this.acceptedAt;
	}

	private async check(): Promise<void> {
		await this.logServices();
		await this.rgb.checkService();
		if (uptime() >= BOOT_SETTLE_S) await this.session.tick();
		if (!(await this.armouryChangedLast())) await this.rgb.keepAlive(KEEP_ALIVE_MS);
	}

	private async initialize(): Promise<void> {
		await streamDeck.connect();
		const stored = this.settings.load().then(async (settings) => {
			if (settings.favoritesVersion !== UNTRANSLATED_VERSION) return settings;
			// Once only, so a name typed later in any language is kept.
			const translated = { favorites: renameStarters(settings.favorites), favoritesVersion: FAVORITES_VERSION };
			await this.settings.update(translated).catch((error: unknown) => logError(`Favorites not renamed: ${String(error)}`));
			return { ...settings, ...translated };
		});
		await this.favorites.restore(stored.then(({ favorites, favoritesVersion }) => (favoritesVersion === FAVORITES_VERSION ? favorites : undefined)));
		const { autoConnect, color, commandMs, favorites, favoritesVersion, live } = await stored;
		if (favoritesVersion !== FAVORITES_VERSION) {
			// Lists from test versions start over; the old one stays in the log. A new installation has none.
			if (favorites) logInfo(`Favorites reset. Previous list: ${JSON.stringify(favorites)}`);
			await this.settings.update({ favorites: undefined, favoritesVersion: FAVORITES_VERSION });
		}
		this.rgb.live = live === true;
		this.session.restore(autoConnect);
		this.rgb.restore(color);
		this.rgb.restoreNormalTime(commandMs);
		this.saveColorOnChange();
		if (SIMULATED) return;
		const run = (): void => void this.check().catch((error: unknown) => logError(`Check failed: ${String(error)}`));
		run();
		setInterval(run, SERVICE_CHECK_MS);
	}

	/** Records the Windows services whenever one changes. */
	private async logServices(): Promise<void> {
		const status = await this.bridge.status().catch(() => undefined);
		const services = status?.services.map(({ name, pid, state }) => `${name}=${state}${pid ? ` (PID ${pid})` : ""}`).join(", ") ?? "no answer from the bridge";
		const starting = this.services === undefined && !status;
		if (services !== this.services) {
			this.services = services;
			// The bridge is still opening on the first check.
			if (!starting) logInfo(`Services: ${services}`);
		}
	}

	private saveColorOnChange(): void {
		let saved = this.rgb.snapshot.target;
		let timer: ReturnType<typeof setTimeout> | undefined;
		this.rgb.subscribe(() => {
			if (this.rgb.snapshot.target === saved) return;
			clearTimeout(timer);
			timer = setTimeout(() => {
				saved = this.rgb.snapshot.target;
				this.settings.update({ color: saved }).catch((error: unknown) => logError(`Color not saved: ${String(error)}`));
			}, SAVE_COLOR_MS);
		});
	}
}
