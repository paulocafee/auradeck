/* Property inspector of the connection key. Values are only inserted as text. */
const byId = (id) => document.getElementById(id);
const MODES = {
	connecting: "ASUS CONECTANDO",
	error: "ERRO — SIMULAÇÃO",
	real: "CONTROLE ADQUIRIDO — cor compartilhada não confirmada",
	simulation: "ASUS DESCONECTADO — SIMULAÇÃO",
};

function render(status) {
	byId("mode").textContent = status.state === "real" && status.sending ? "CONTROLE ADQUIRIDO — ENVIANDO COR" : status.state === "real" && status.accepted ? "ASUS REAL — COMANDO ACEITO" : MODES[status.state] ?? status.state;
	byId("color").textContent = `${status.hex} · RGB ${status.rgb.red}, ${status.rgb.green}, ${status.rgb.blue}`;
	byId("swatch").style.backgroundColor = /^#[0-9A-F]{6}$/i.test(status.hex) ? status.hex : "transparent";
	byId("operation").textContent = status.lastOperation;
	byId("message").textContent = status.message ?? "—";
	byId("bridge").textContent = status.bridge;
	byId("service").textContent = status.lightingService;
	byId("gameService").textContent = status.gameService;
	byId("rest").textContent = status.rest;
	byId("acquisition").textContent = status.acquisitionMs == null ? "—" : `${(status.acquisitionMs / 1000).toFixed(1)} s`;
	byId("response").textContent = status.lastResponse;
	if (status.categoryResult && byId("categoryStatus").textContent === "Nenhum diagnóstico enviado.") {
		const result = status.categoryResult;
		byId("categoryStatus").textContent = `${result.time} · ${result.category} · ${result.color}: ${result.response}`;
	}

	const list = byId("categories");
	list.textContent = "";
	for (const category of status.categories) {
		const item = document.createElement("li");
		item.textContent = `${category.label}: ${category.validation}; ${status.accepted ? "lote aceito (sem confirmação individual)" : status.state === "error" ? "falha de comunicação ou resposta; disponibilidade individual desconhecida" : "sem aceite atual para a cor compartilhada"}`;
		list.appendChild(item);
	}
}

// Entry point called by the Stream Deck application.
window.connectElgatoStreamDeckSocket = (port, uuid, registerEvent, _info, actionInfo) => {
	const action = JSON.parse(actionInfo).action;
	const socket = new WebSocket(`ws://127.0.0.1:${port}`);
	let token;
	const send = (payload) => socket.send(JSON.stringify({ action, context: uuid, event: "sendToPlugin", payload }));
	const refresh = () => send({ command: "refresh" });
	const clearConfirmation = () => { token = undefined; byId("confirmCategory").disabled = true; };
	socket.addEventListener("open", () => {
		socket.send(JSON.stringify({ event: registerEvent, uuid }));
		refresh();
	});
	byId("refresh").addEventListener("click", () => { if (socket.readyState === WebSocket.OPEN) refresh(); });
	byId("category").addEventListener("change", clearConfirmation);
	byId("testColor").addEventListener("input", clearConfirmation);
	byId("prepareCategory").addEventListener("click", () => {
		clearConfirmation();
		if (socket.readyState === WebSocket.OPEN) send({ command: "prepareCategory", category: byId("category").value, color: byId("testColor").value });
	});
	byId("confirmCategory").addEventListener("click", () => {
		if (socket.readyState === WebSocket.OPEN && token) {
			send({ command: "confirmCategory", token });
			clearConfirmation();
			byId("categoryStatus").textContent = "Enviando comando individual…";
		}
	});
	socket.addEventListener("message", (event) => {
		const data = JSON.parse(event.data);
		if (data.event !== "sendToPropertyInspector") return;
		const payload = data.payload;
		if (payload.state) {
			render(payload);
		} else if (payload.event === "categoryPrepared") {
			if (payload.category !== byId("category").value || payload.color.toLowerCase() !== byId("testColor").value.toLowerCase()) return;
			token = payload.token;
			byId("confirmCategory").disabled = false;
			byId("categoryStatus").textContent = `Confirme ${payload.category}, cor ${payload.color}, em até 30 segundos.`;
		} else if (payload.event === "categoryResult") {
			byId("categoryStatus").textContent = `${payload.time} · ${payload.category} · ${payload.color}: ${payload.response}`;
		} else if (payload.event === "categoryError") {
			clearConfirmation();
			byId("categoryStatus").textContent = payload.message;
		}
	});
};
