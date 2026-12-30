import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { describe, expect, it } from "vitest";

class Element {
	public disabled = false;
	public readonly handlers = new Map<string, () => void>();
	public style = { backgroundColor: "" };
	public textContent = "";
	public value = "";

	public addEventListener(event: string, handler: () => void): void {
		this.handlers.set(event, handler);
	}

	public appendChild(): void {}

	public fire(event: string): void {
		this.handlers.get(event)?.();
	}
}

class Socket {
	public static readonly OPEN = 1;
	public static instance: Socket;
	public readonly handlers = new Map<string, (event: { data: string }) => void>();
	public readyState = Socket.OPEN;
	public readonly sent: string[] = [];

	public constructor() {
		Socket.instance = this;
	}

	public addEventListener(event: string, handler: (event: { data: string }) => void): void {
		this.handlers.set(event, handler);
	}

	public emit(payload: object): void {
		this.handlers.get("message")?.({ data: JSON.stringify({ event: "sendToPropertyInspector", payload }) });
	}

	public send(data: string): void {
		this.sent.push(data);
	}
}

describe("connection inspector", () => {
	it("shows pending and accepted states and confirms a category explicitly", () => {
		const elements = new Map<string, Element>();
		const get = (id: string): Element => {
			if (!elements.has(id)) elements.set(id, new Element());
			return elements.get(id)!;
		};
		const window: { connectElgatoStreamDeckSocket: (port: number, uuid: string, register: string, info: string, action: string) => void } = {
			connectElgatoStreamDeckSocket: (): void => {},
		};
		runInNewContext(readFileSync("com.auradeck.plugin.sdPlugin/ui/connection.js", "utf8"), {
			window,
			document: { getElementById: get, createElement: () => new Element() },
			WebSocket: Socket,
		});
		window.connectElgatoStreamDeckSocket(1, "id", "register", "", '{"action":"connection"}');
		const socket = Socket.instance;
		socket.handlers.get("open")?.({ data: "" });
		const snapshot = {
			state: "real", accepted: false, sending: true, hex: "#FF0000", rgb: { red: 255, green: 0, blue: 0 },
			lastOperation: "enviando", bridge: "ok", lightingService: "running", gameService: "running",
			rest: "ok", lastResponse: "aguardando", categories: [], acquisitionMs: 20,
		};
		socket.emit({ ...snapshot, state: "simulation", sending: false });
		expect(get("mode").textContent).toContain("SIMULAÇÃO");
		socket.emit({ ...snapshot, state: "error", sending: false });
		expect(get("mode").textContent).toContain("ERRO");
		socket.emit(snapshot);
		expect(get("mode").textContent).toContain("ENVIANDO");
		socket.emit({ ...snapshot, accepted: true, sending: false });
		expect(get("mode").textContent).toContain("COMANDO ACEITO");

		get("category").value = "Motherboard_LED_Strip";
		get("testColor").value = "#ff0000";
		get("prepareCategory").fire("click");
		expect(JSON.parse(socket.sent.at(-1)!).payload.command).toBe("prepareCategory");
		expect(socket.sent.some((item) => item.includes("confirmCategory"))).toBe(false);
		socket.emit({ event: "categoryPrepared", category: "Motherboard_LED_Strip", color: "#FF0000", token: "one" });
		expect(get("confirmCategory").disabled).toBe(false);
		get("confirmCategory").fire("click");
		expect(JSON.parse(socket.sent.at(-1)!).payload).toEqual({ command: "confirmCategory", token: "one" });
		expect(get("confirmCategory").disabled).toBe(true);
		socket.emit({ event: "categoryResult", category: "Motherboard_LED_Strip", color: "#FF0000", time: "12:00", response: "result 0 — confirme visualmente" });
		expect(get("categoryStatus").textContent).toContain("confirme visualmente");
	});

	it("allows configuring a favorite name and reports a disconnected inspector", () => {
		const elements = new Map<string, Element>();
		const get = (id: string): Element => {
			if (!elements.has(id)) elements.set(id, new Element());
			return elements.get(id)!;
		};
		const window: { connectElgatoStreamDeckSocket: (port: number, uuid: string, register: string, info: string, action: string) => void } = {
			connectElgatoStreamDeckSocket: (): void => {},
		};
		runInNewContext(readFileSync("com.auradeck.plugin.sdPlugin/ui/save-favorite.js", "utf8"), {
			window, document: { getElementById: get }, WebSocket: Socket,
		});
		window.connectElgatoStreamDeckSocket(1, "key", "register", "", '{"payload":{"settings":{"name":"Antigo"}}}');
		const socket = Socket.instance;
		socket.handlers.get("open")?.({ data: "" });
		expect(get("name").value).toBe("Antigo");
		get("name").value = "  Novo  ";
		get("name").fire("change");
		expect(JSON.parse(socket.sent.at(-1)!)).toMatchObject({ event: "setSettings", context: "key", payload: { name: "Novo" } });
		socket.readyState = 3;
		get("name").fire("change");
		expect(get("status").textContent).toContain("desconectado");
	});
});
