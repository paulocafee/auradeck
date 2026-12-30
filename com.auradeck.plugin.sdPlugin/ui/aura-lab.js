/* Property inspector of the Aura lab. Values are only inserted as text. */
const byId = (id) => document.getElementById(id);
let socket;
let context;
let actionUuid;

function refresh() {
	socket.send(JSON.stringify({ action: actionUuid, context, event: "sendToPlugin", payload: { command: "refresh" } }));
}

function append(parent, tag, text) {
	const node = document.createElement(tag);
	node.textContent = text ?? "";
	parent.appendChild(node);
	return node;
}

function renderSection(section) {
	const box = append(byId("sections"), "section");
	const title = append(box, "h4", `${section.title} `);
	append(title, "span", section.modeLabel).className = `badge ${section.mode}`;
	append(box, "div", `Origem: ${section.origin}`);
	append(box, "div", `Descoberta: ${section.discovery}`);
	append(box, "div", `Escrita: ${section.write}`);

	const list = append(box, "ul");
	for (const device of section.devices) {
		append(
			list,
			"li",
			`${device.name} · ${device.type} · ${device.leds ?? "?"} LEDs · ${device.color} · ${device.capabilities}`,
		);
	}

	for (const note of section.notes) {
		append(box, "div", note);
	}
}

function appendColors(parent, colors) {
	for (const color of colors) {
		if (/^#[0-9A-F]{6}$/i.test(color)) {
			const swatch = append(parent, "span", "");
			swatch.className = "swatch";
			swatch.style.backgroundColor = color;
		}

		append(parent, "span", `${color} `);
	}
}

const when = (value) => (value ? new Date(value).toLocaleString("pt-BR") : "—");

function renderMonitor(monitor) {
	byId("monitorStatus").textContent = monitor.error ? `${monitor.status} (${monitor.error})` : monitor.status;
	byId("monitorWritten").textContent = `perfil ${when(monitor.files.profile?.writtenAt)} · script ${when(
		monitor.files.script?.writtenAt,
	)}`;

	const current = byId("monitorColor");
	current.textContent = "";
	appendColors(current, [...new Set((monitor.files.script?.devices ?? []).flatMap((device) => device.after))]);

	const change = monitor.lastColorChange;
	byId("monitorChange").textContent = change
		? `${when(change.detectedAt)} · ${change.file} · ${change.ledCount} entradas`
		: "nenhuma desde o início do monitor";

	const list = byId("monitorDevices");
	list.textContent = "";
	for (const device of change?.devices ?? []) {
		const item = append(list, "li", `${device.name}${device.virtual ? " (virtual)" : ""} · ${device.changed} · `);
		appendColors(item, device.before);
		append(item, "span", "→ ");
		appendColors(item, device.after);
	}
}

function render(snapshot) {
	if (snapshot.monitor) {
		renderMonitor(snapshot.monitor);
	}

	// Live monitor updates carry nothing else.
	if (!snapshot.sections) {
		return;
	}

	byId("bridge").textContent = snapshot.bridge;
	byId("sdk").textContent = snapshot.sdkVersion;
	byId("service").textContent = snapshot.service;
	byId("acquired").textContent = snapshot.bridgeControlAcquired == null ? "desconhecido" : snapshot.bridgeControlAcquired ? "controle COM reportado como adquirido" : "controle COM não adquirido";
	byId("restState").textContent = snapshot.restState;
	byId("sections").textContent = "";
	snapshot.sections.forEach(renderSection);
}

byId("refresh").addEventListener("click", refresh);

// Entry point called by the Stream Deck application.
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	context = uuid;
	actionUuid = JSON.parse(actionInfo).action;
	socket = new WebSocket(`ws://127.0.0.1:${port}`);
	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		refresh();
	});
	socket.addEventListener("message", (event) => {
		const data = JSON.parse(event.data);
		if (data.event === "sendToPropertyInspector") {
			render(data.payload);
		}
	});
};
