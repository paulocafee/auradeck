import { readFileSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { describe, expect, it, vi } from "vitest";

vi.mock("@elgato/streamdeck", () => ({ default: { logger: { info: vi.fn(), error: vi.fn() } } }));

import { FileLog } from "../src/controllers/diagnostic-log.js";
import { Panel } from "../src/controllers/panel.js";
import { RgbController } from "../src/controllers/rgb-controller.js";
import { SettingsBackup } from "../src/controllers/settings-backup.js";
import { FavoriteStore } from "../src/favorites/favorite-store.js";
import { SimulatedRgbProvider } from "../src/rgb/simulated-rgb-provider.js";

class Element {
	public checked = false;
	public children: Element[] = [];
	public className = "";
	public readonly handlers = new Map<string, () => void>();
	public hidden = true;
	public style: Record<string, string> = {};
	public textContent = "";
	public value = "";
	public addEventListener(name: string, handler: () => void): void {
		this.handlers.set(name, handler);
	}
	public appendChild(child: Element): void {
		this.children.push(child);
	}
	public fire(name: string): void {
		this.handlers.get(name)!();
	}
	public replaceChildren(...children: Element[]): void {
		this.children = children;
	}
}

type Page = { get: (id: string) => Element; receive: (payload: object) => void; sent: { event: string; payload: Record<string, unknown> }[] };

function open(action: string, settings = {}): Page {
	const elements = new Map<string, Element>();
	const get = (id: string): Element => elements.get(id) ?? elements.set(id, new Element()).get(id)!;
	const handlers = new Map<string, (event: { data: string }) => void>();
	const sent: Page["sent"] = [];
	const window: { connectElgatoStreamDeckSocket?: (...args: unknown[]) => void } = {};
	class Socket {
		public static readonly OPEN = 1;
		public readyState = 1;
		public addEventListener(name: string, handler: (event: { data: string }) => void): void {
			handlers.set(name, handler);
		}
		public send(data: string): void {
			sent.push(JSON.parse(data));
		}
	}
	runInNewContext(readFileSync("com.paulocafee.auradeck.sdPlugin/ui/panel.js", "utf8"), {
		document: { createElement: () => new Element(), getElementById: get }, WebSocket: Socket, window,
	});
	window.connectElgatoStreamDeckSocket!(1, "id", "register", "", JSON.stringify({ action: `com.paulocafee.auradeck.${action}`, payload: { settings } }));
	handlers.get("open")!({ data: "" });
	return { get, receive: (payload) => handlers.get("message")!({ data: JSON.stringify({ event: "sendToPropertyInspector", payload }) }), sent };
}

const REPLY = { event: "panel", favorites: [{ hex: "#FF0000", name: "Red" }], live: true, message: "" };

describe("shared panel page", () => {
	it("chooses the color and name of a key", () => {
		const { get, sent } = open("color", { color: "#00FF00", name: "Green" });
		expect(get("colorSection").hidden).toBe(false);
		expect(get("stepSection").hidden).toBe(true);
		expect(get("hex").value).toBe("#00FF00");
		get("hex").value = "ff0080";
		get("hex").fire("change");
		expect(sent.at(-1)).toMatchObject({ event: "setSettings", payload: { color: "#FF0080", name: "Green" } });
		const before = sent.length;
		get("hex").value = "rosa";
		get("hex").fire("change");
		expect(sent).toHaveLength(before);
		expect(get("hexError").hidden).toBe(false);
		get("hex").value = "#ff0080";
		get("hex").fire("change");
		expect(get("hexError").hidden).toBe(true);
		get("help").fire("click");
		expect(sent.at(-1)).toMatchObject({ event: "openUrl", payload: { url: expect.stringMatching(/^https:/) as string } });
		expect(get("hex").value).toBe("#FF0080");
	});

	it("shows the step while sliding and saves it on release", () => {
		const { get, sent } = open("saturation", { step: 10 });
		expect(get("stepValue").textContent).toBe("+/- 10 %");
		expect([get("liveSection").hidden, get("stepSection").hidden]).toEqual([false, false]);
		expect([open("favorites").get("liveSection").hidden, open("favorites").get("stepSection").hidden]).toEqual([false, true]);
		const before = sent.length;
		get("step").value = "25";
		get("step").fire("input");
		expect(get("stepValue").textContent).toBe("+/- 25 %");
		expect(sent).toHaveLength(before);
		get("step").fire("change");
		expect(sent.at(-1)!.payload).toEqual({ step: 25 });
		expect(open("hue").get("stepValue").textContent).toBe("+/- 5 °");
	});

	it("chooses a favorite and keeps a deleted one visible", () => {
		const { get, receive, sent } = open("apply-favorite", { favorite: "#0000FF" });
		receive(REPLY);
		expect(get("live").checked).toBe(true);
		expect(get("liveSection").hidden).toBe(true);
		expect(get("favorite").children.map(({ textContent }) => textContent)).toEqual(["Selected on the Favorites dial", "Red (#FF0000)", "#0000FF (deleted)"]);
		expect(get("favorite").value).toBe("#0000FF");
		get("favorite").value = "#FF0000";
		get("favorite").fire("change");
		expect(sent.at(-1)!.payload).toEqual({ favorite: "#FF0000" });
		get("live").checked = false;
		get("live").fire("change");
		expect(sent.at(-1)).toMatchObject({ event: "sendToPlugin", payload: { command: "setLive", enabled: false } });
	});
});

describe("panel commands", () => {
	it("changes live only after saving it and removes favorites", async () => {
		const rgb = new RgbController(new SimulatedRgbProvider());
		const update = vi.fn(async () => {});
		const panel = new Panel(rgb, new FavoriteStore(), { update });
		expect(await panel.handle({ command: "refresh" })).toMatchObject({ live: false, message: "" });
		update.mockRejectedValueOnce(new Error("disco"));
		await expect(panel.handle({ command: "setLive", enabled: true })).rejects.toThrow("disco");
		expect(rgb.live).toBe(false);
		expect(await panel.handle({ command: "setLive", enabled: true })).toMatchObject({ live: true });
		expect(update).toHaveBeenLastCalledWith({ live: true });
		const removed = await panel.handle({ command: "removeFavorite", hex: "#FF0000" });
		expect(removed?.favorites).toHaveLength(4);
		expect(removed?.message).toBe("Favorite deleted.");
		for (const unknown of [null, "x", { command: "other" }]) expect(await panel.handle(unknown)).toBeUndefined();
	});
});

describe("settings copy", () => {
	it("restores what Stream Deck erased and never hides newer values", async () => {
		const folder = await mkdtemp(join(tmpdir(), "auradeck-settings-"));
		try {
			const onError = vi.fn();
			const backup = new SettingsBackup(onError, join(folder, "AuraDeck", "settings.json"));
			expect(await backup.complete({ live: true })).toEqual({ live: true });
			await backup.save({ favorites: [{ hex: "#000001", name: "Um" }], live: true });
			expect(await backup.complete({})).toEqual({ favorites: [{ hex: "#000001", name: "Um" }], live: true });
			expect(await backup.complete({ live: false })).toMatchObject({ live: false });
			expect(onError).not.toHaveBeenCalled();
			await writeFile(join(folder, "AuraDeck", "settings.json"), "{");
			expect(await backup.complete({ live: true })).toEqual({ live: true });
			expect(onError).toHaveBeenCalledOnce();
		} finally {
			await rm(folder, { force: true, recursive: true });
		}
	});
});

describe("log file", () => {
	it("writes one line per message and keeps one previous file", async () => {
		const folder = await mkdtemp(join(tmpdir(), "auradeck-log-"));
		try {
			const path = join(folder, "logs", "auradeck.log");
			const log = new FileLog(path, 40);
			void log.write("INFO", "um");
			await log.write("ERROR", "dois\nlinhas");
			expect(await readFile(path, "utf8")).toMatch(/^\d{4}-\d\d-\d\d [\d:.]+ INFO {2}um\n.* ERROR dois \| linhas\n$/);
			await log.write("INFO", "três");
			expect((await readdir(join(folder, "logs"))).sort()).toEqual(["auradeck.log", "auradeck.old.log"]);
			expect(await readFile(path, "utf8")).toContain("três");
		} finally {
			await rm(folder, { force: true, recursive: true });
		}
	});
});
