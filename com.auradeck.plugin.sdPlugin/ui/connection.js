/* Property inspector of the connection key. Values are only inserted as text. */
const byId = (id) => document.getElementById(id);
const STATES = {
	acquisitionError: "ERRO DE AQUISIÇÃO",
	communicationError: "ERRO DE COMUNICAÇÃO",
	connected: "CONECTADO",
	connecting: "CONECTANDO (pode levar 30 s)",
	disconnected: "DESCONECTADO",
	serviceUnavailable: "SERVIÇO ASUS INDISPONÍVEL",
	unknown: "ESTADO DESCONHECIDO",
};
const SERVICES = { notInstalled: "não instalado", running: "em execução", stopped: "parado", unknown: "desconhecido" };
const time = (iso) => (iso ? new Date(iso).toLocaleTimeString("pt-BR") : "—");

function describe(status) {
	const base = STATES[status.state] ?? status.state;
	if (status.state !== "connected") return base;
	const session = status.resumed ? `${base} (sessão retomada)` : base;
	return `${session} — ${status.sending ? "enviando cor" : status.accepted ? "cor aceita" : "cor atual não enviada"}`;
}

function render(status) {
	byId("mode").textContent = describe(status);
	byId("provider").textContent = status.simulated ? "SIMULAÇÃO — nenhum hardware é controlado" : "ASUS Aura (REST)";
	byId("color").textContent = status.hex;
	byId("swatch").style.backgroundColor = /^#[0-9A-F]{6}$/i.test(status.hex) ? status.hex : "transparent";
	byId("error").textContent = status.lastError ?? "nenhum";
	byId("attempt").textContent = time(status.lastAttempt);
	byId("checkedAt").textContent = time(status.checkedAt);
	byId("gameService").textContent = SERVICES[status.gameService] ?? status.gameService;
	byId("lightingService").textContent = SERVICES[status.lightingService] ?? status.lightingService;
	byId("port").textContent = status.port ? "porta local aberta" : "porta local fechada";
	byId("bridge").textContent = status.bridge ? "respondendo" : "sem resposta";
	byId("operation").textContent = status.lastOperation;
	byId("response").textContent = status.lastResponse;
	byId("includeHeaders").checked = status.includeHeaders === true;
}

// Entry point called by the Stream Deck application.
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const action = JSON.parse(actionInfo).action;
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	let token;
	const send = (payload) => {
		if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ action, context: uuid, event: "sendToPlugin", payload }));
	};
	const clearConfirmation = () => { token = undefined; byId("confirmCategory").disabled = true; };

	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		send({ command: "refresh" });
		setInterval(() => send({ command: "refresh" }), 5000);
	});
	byId("includeHeaders").addEventListener("change", () => send({ command: "includeHeaders", enabled: byId("includeHeaders").checked }));
	byId("category").addEventListener("change", clearConfirmation);
	byId("testColor").addEventListener("input", clearConfirmation);
	byId("prepareCategory").addEventListener("click", () => {
		clearConfirmation();
		send({ command: "prepareCategory", category: byId("category").value, color: byId("testColor").value });
	});
	byId("confirmCategory").addEventListener("click", () => {
		if (!token) return;
		send({ command: "confirmCategory", token });
		clearConfirmation();
		byId("categoryStatus").textContent = "Enviando…";
	});
	socket.addEventListener("message", (event) => {
		const { event: name, payload } = JSON.parse(event.data);
		if (name !== "sendToPropertyInspector") return;
		if (payload.event === "status") {
			render(payload);
		} else if (payload.event === "categoryPrepared") {
			if (payload.category !== byId("category").value || payload.color.toLowerCase() !== byId("testColor").value.toLowerCase()) return;
			token = payload.token;
			byId("confirmCategory").disabled = false;
			byId("categoryStatus").textContent = `Confirme ${payload.category}, cor ${payload.color}, em até 30 segundos.`;
		} else if (payload.event === "categoryResult") {
			byId("categoryStatus").textContent = `${time(payload.time)} · ${payload.category} · ${payload.color}: ${payload.response}`;
		} else if (payload.event === "categoryError") {
			clearConfirmation();
			byId("categoryStatus").textContent = payload.message;
		}
	});
};
