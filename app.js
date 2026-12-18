// Your Mind: web estàtica. L'amfitrió fa de servidor i la resta s'hi connecta per WebRTC (PeerJS).
const $app = document.getElementById("app");
const GAME_NAME = "Your Mind";
const PREFIX = "yourmind-v1-";
const PEER_OPTS = { debug: 1 };
// Per a proves: ?peerserver=127.0.0.1:9000 fa servir un servidor PeerJS propi
(() => {
  const ps = new URLSearchParams(location.search).get("peerserver") || localStorage.getItem("ym_peerserver");
  if (!ps) return;
  localStorage.setItem("ym_peerserver", ps);
  const [host, port] = ps.split(":");
  Object.assign(PEER_OPTS, { host, port: Number(port || 443), path: "/", secure: location.protocol === "https:" && !/^(127\.|localhost)/.test(host) });
})();

let token = localStorage.getItem("ym_token");
if (!token) {
  token = (crypto.randomUUID ? crypto.randomUUID() : String(Math.random()).slice(2) + Date.now());
  localStorage.setItem("ym_token", token);
}
let state = null;
let localSettings = null;
let status = ""; // missatge de connexió
let peer = null;
let role = null; // "host" | "client"
let room = null; // només a l'amfitrió
const conns = new Map(); // token -> DataConnection (a l'amfitrió)
let hostConn = null; // al client
let retryTimer = null;
let wakeLock = null;
let askBoards = false; // pantalla "Teniu pissarres?" en crear una partida

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const nameOf = (t) => (state?.players.find((p) => p.token === t)?.name) ?? "?";
const hearts = (n) => (n > 0 ? "❤️".repeat(Math.min(n, 10)) : "💀");
const session = {
  get: () => JSON.parse(localStorage.getItem("ym_session") || "null"),
  set: (s) => localStorage.setItem("ym_session", JSON.stringify(s)),
  clear: () => { localStorage.removeItem("ym_session"); localStorage.removeItem("ym_room"); },
};

function setState(s) {
  const prev = state;
  state = s;
  render(prev);
}
function setStatus(s) { status = s; render(state); }

/* ---------------- Amfitrió ---------------- */

function newCode() {
  const L = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  return Array.from({ length: 4 }, () => L[Math.floor(Math.random() * L.length)]).join("");
}

function hostBroadcast() {
  if (!room) return;
  localStorage.setItem("ym_room", JSON.stringify(room));
  for (const p of room.players) {
    if (p.token === token) continue;
    const c = conns.get(p.token);
    if (c && c.open) c.send({ t: "state", s: Game.viewFor(room, p.token) });
  }
  if (room.players.some((p) => p.token === token)) setState(Game.viewFor(room, token));
}

function startHostPeer(code, onReady, attempt = 0) {
  peer?.destroy();
  peer = new Peer(PREFIX + code, PEER_OPTS);
  peer.on("open", () => { setStatus(""); onReady(); keepAwake(); });
  peer.on("connection", (conn) => onHostConnection(conn));
  peer.on("disconnected", () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 1000); });
  peer.on("error", (e) => {
    if (e.type === "unavailable-id") {
      if (room) {
        // Recarregant la pàgina: el codi encara està reservat uns segons
        if (attempt < 30) { setStatus("Recuperant la sala…"); setTimeout(() => startHostPeer(code, onReady, attempt + 1), 2000); }
        else setStatus("No s'ha pogut recuperar la sala. Crea'n una de nova.");
      } else startHostPeer(newCode(), onReady); // codi ocupat: en provem un altre
      return;
    }
    if (["network", "server-error", "socket-error", "socket-closed"].includes(e.type)) setStatus("Sense connexió al servidor de connexions. Reintentant…");
    console.warn(e);
  });
}

function onHostConnection(conn) {
  let t = null;
  conn.on("data", (msg) => {
    if (!msg || typeof msg !== "object") return;
    if (msg.type === "join") {
      if (typeof msg.token !== "string" || msg.token.length < 8) return;
      const err = Game.handle(room, msg.token, "join", { name: msg.name });
      if (err) { conn.send({ t: "err", m: err, fatal: true }); return; }
      t = msg.token;
      const old = conns.get(t);
      if (old && old !== conn) old.close();
      conns.set(t, conn);
      Game.setConnected(room, t, true);
      return hostBroadcast();
    }
    if (!t || !room.players.some((p) => p.token === t)) return;
    const err = Game.handle(room, t, msg.type, msg.data || {});
    if (err) conn.send({ t: "err", m: err });
    if (msg.type === "leave") { conn.send({ t: "kicked", self: true }); conns.delete(t); }
    hostBroadcast();
  });
  conn.on("close", () => {
    if (t && conns.get(t) === conn) {
      conns.delete(t);
      Game.setConnected(room, t, false);
      hostBroadcast();
    }
  });
}

function createRoom(name) {
  role = "host";
  setStatus("Creant la sala…");
  const code = newCode();
  startHostPeer(code, () => {
    const c = peer.id.slice(PREFIX.length);
    room = Game.createRoom(c, token, name);
    session.set({ role: "host", code: c, name });
    hostBroadcast();
  });
}

// Partida amb pissarres: tot passa en aquest mòbil, sense connexions ni sala per compartir
function createBoardGame(name) {
  role = "host";
  peer?.destroy(); peer = null;
  room = Game.createRoom("LOCAL", token, name, { pissarres: true });
  session.set({ role: "host", code: room.code, name, pissarres: true });
  keepAwake();
  hostBroadcast();
}

function resumeHost(saved) {
  role = "host";
  room = saved;
  if (room.settings.pissarres) { keepAwake(); return hostBroadcast(); }
  room.players.forEach((p) => (p.connected = p.token === token));
  setStatus("Recuperant la sala…");
  startHostPeer(room.code, () => hostBroadcast());
}

async function keepAwake() {
  // L'amfitrió fa de servidor: evitem que la pantalla s'apagui
  try { if ("wakeLock" in navigator && !wakeLock) { wakeLock = await navigator.wakeLock.request("screen"); wakeLock.addEventListener("release", () => (wakeLock = null)); } } catch {}
}
document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && role === "host") keepAwake(); });

/* ---------------- Client ---------------- */

function joinRoom(code, name) {
  code = String(code || "").trim().toUpperCase();
  if (!/^[A-Z]{4}$/.test(code)) return toast("El codi són 4 lletres");
  if (!name) return toast("Posa un nom");
  role = "client";
  session.set({ role: "client", code, name });
  connectClient();
}

function connectClient() {
  const s = session.get();
  if (!s || s.role !== "client") return;
  clearTimeout(retryTimer);
  setStatus("Connectant a la sala " + s.code + "…");
  const go = () => {
    hostConn?.close();
    const conn = peer.connect(PREFIX + s.code, { reliable: true });
    hostConn = conn;
    conn.on("open", () => { setStatus(""); conn.send({ type: "join", token, name: s.name }); });
    conn.on("data", (msg) => {
      if (msg.t === "state") setState(msg.s);
      else if (msg.t === "err") {
        toast(msg.m);
        if (msg.fatal) { session.clear(); role = null; conn.close(); setState(null); setStatus(""); }
      } else if (msg.t === "kicked") {
        session.clear(); role = null; conn.close(); setStatus("");
        if (!msg.self) toast("Has sortit de la sala");
        setState(null);
      } else if (msg.t === "closed") {
        session.clear(); role = null; conn.close(); setStatus(""); toast("L'amfitrió ha tancat la sala"); setState(null);
      }
    });
    conn.on("close", () => { if (hostConn === conn && session.get()) scheduleRetry(); });
  };
  if (peer && !peer.destroyed && peer.open) go();
  else {
    peer?.destroy();
    peer = new Peer(PEER_OPTS);
    peer.on("open", go);
    peer.on("disconnected", () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 1000); });
    peer.on("error", (e) => {
      if (e.type === "peer-unavailable") {
        if (!state) { session.clear(); role = null; setStatus(""); toast("Aquesta sala no existeix o l'amfitrió no està connectat"); }
        else scheduleRetry();
      } else if (["network", "server-error", "socket-error", "socket-closed"].includes(e.type)) scheduleRetry();
      console.warn(e);
    });
  }
}

function scheduleRetry() {
  clearTimeout(retryTimer);
  setStatus("S'ha perdut la connexió amb l'amfitrió. Reconnectant…");
  retryTimer = setTimeout(connectClient, 3000);
}
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible" && role === "client" && !(hostConn && hostConn.open)) connectClient();
});

/* ---------------- Accions ---------------- */

function emit(type, data) {
  if (role === "host" && room) {
    const err = Game.handle(room, token, type, data || {});
    if (err) toast(err);
    hostBroadcast();
  } else if (hostConn && hostConn.open) hostConn.send({ type, data });
  else toast("Sense connexió amb l'amfitrió");
}

function closeRoom() {
  for (const c of conns.values()) { try { c.send({ t: "closed" }); } catch {} }
  setTimeout(() => { peer?.destroy(); peer = null; }, 300);
  conns.clear();
  room = null; role = null;
  session.clear();
  wakeLock?.release?.();
  setState(null);
}

function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.remove("hidden");
  clearTimeout(toast.t);
  toast.t = setTimeout(() => el.classList.add("hidden"), 2800);
}
function render(prev) {
  const saved = {};
  let focused = document.activeElement?.id;
  $app.querySelectorAll("input[id]").forEach((i) => (saved[i.id] = i.type === "checkbox" ? i.checked : i.value));
  $app.innerHTML = view();
  for (const [id, v] of Object.entries(saved)) {
    const el = document.getElementById(id);
    if (!el || el.dataset.keep === "no") continue;
    if (el.type === "checkbox") continue;
    el.value = v;
  }
  if (focused) document.getElementById(focused)?.focus();
  bind();
  // vibració quan hi ha un error nou
  if (prev?.round_ && state?.round_ && state.round_.errors > prev.round_.errors) {
    navigator.vibrate?.(300);
    document.querySelector(".banner.bad")?.classList.add("shake");
  }
}
function view() {
  const bar = status ? `<div class="banner info">${esc(status)}${!state ? ' <button class="ghost" data-act="cancelConnect">Cancel·lar</button>' : ""}</div>` : "";
  return bar + mainView();
}

function mainView() {
  if (!state) return homeView();
  switch (state.phase) {
    case "lobby": return lobbyView();
    case "writing": return topbar() + writingView();
    case "playing": return topbar() + playingView();
    case "voting": return topbar() + votingView();
    case "roundEnd": return topbar() + roundEndView();
    case "gameOver": return gameOverView();
  }
  return "";
}

function topbar() {
  return `<div class="topbar">
    <span class="stat">Ronda ${state.round}/${state.settings.rounds}</span>
    <span class="stat">${hearts(state.lives)}</span>
    <span class="stat">🛟 ${state.comodins}</span>
  </div>`;
}

function askBoardsView() {
  return `
  <h1>Your <span>Mind</span></h1>
  <div class="card">
    <h2 style="margin-top:0">Teniu pissarres? ✍️</h2>
    <p class="muted small">Si cadascú té una pissarra (o un paper), podeu jugar només amb aquest mòbil: només tu veuràs la pregunta i decidiràs quan perdeu una vida o gasteu un comodí. La resta no cal que entri a la sala.</p>
    <button class="ok" data-act="boardsYes">Sí, tenim pissarres</button>
    <button class="secondary" data-act="boardsNo">No, cadascú amb el seu mòbil</button>
    <button class="ghost" data-act="boardsBack">Tornar</button>
  </div>`;
}

function homeView() {
  if (askBoards) return askBoardsView();
  const params = new URLSearchParams(location.search);
  const code = params.get("sala") || "";
  const name = localStorage.getItem("ym_name") || "";
  return `
  <h1>Your <span>Mind</span></h1>
  <p class="muted">Una pregunta. Una pissarra. Ordeneu les respostes sense dir-vos res.</p>
  <div class="card">
    <label for="name">El teu nom</label>
    <input id="name" maxlength="20" autocomplete="nickname" value="${esc(name)}" placeholder="Ex: Martí" />
    <label for="code">Codi de sala</label>
    <input id="code" maxlength="4" value="${esc(code)}" placeholder="ABCD" style="text-transform:uppercase;letter-spacing:6px" />
    <button data-act="join">Entrar a la sala</button>
    <button class="secondary" data-act="create">Crear una sala nova</button>
  </div>
  <details class="card"><summary>Com es juga?</summary>${rulesHtml()}</details>`;
}

function rulesHtml() {
  return `<ol class="small">
    <li>El creador de la sala llença una pregunta. Tothom la veu al mòbil.</li>
    <li>Cadascú escriu la seva resposta (un número) a la pissarra, d'amagat. Si la comprovació automàtica està activada, també l'escriu al mòbil (ningú més la veu).</li>
    <li>Quan tothom està llest, comença l'ordenació: <b>sense parlar</b>, qui cregui que té el número més baix baixa la pissarra al mig i prem <b>“Baixo la pissarra”</b>. I així fins al més alt.</li>
    <li>Si algú baixa la pissarra quan algú altre en tenia una de més baixa, perdeu una vida ❤️ i les pissarres més baixes queden descartades.</li>
    <li><b>Comodí 🛟:</b> si tots els que queden l'accepten, es revela qui té el número més baix i es juga sol.</li>
    <li>Cada 3 rondes superades guanyeu un comodí, i a la ronda 4, 8... una vida extra.</li>
    <li><b>Amb pissarres:</b> en crear la partida, si dieu que teniu pissarres, només cal el mòbil de qui la crea. Ell llegeix les preguntes i marca quan perdeu una vida o gasteu un comodí.</li>
    <li><b>Mode impostor:</b> una persona rep una pregunta lleugerament diferent i ni ella ho sap. Quan tothom ha escrit, es llegeix la pregunta real en veu alta i l'impostor ha de dissimular. Al final de la ronda voteu qui era.</li>
  </ol>`;
}

function lobbyView() {
  const s = localSettings && state.isHost ? localSettings : state.settings;
  const link = shareUrl();
  const dis = state.isHost ? "" : "disabled";
  if (s.pissarres) return boardLobbyView(s);
  return `
  <h1 class="center">Your <span>Mind</span></h1>
  <div class="card center">
    <div class="muted small">Codi de la sala</div>
    <div class="code">${state.code}</div>
    <div class="small"><a class="link" href="${link}">${esc(link)}</a></div>
    <button class="secondary" data-act="share">Compartir enllaç</button>
  </div>
  <div class="card">
    <h2 style="margin-top:0">Jugadors (${state.players.length})</h2>
    <ul class="players">${state.players.map((p) => `
      <li><span><span class="dot ${p.connected ? "" : "off"}"></span>${esc(p.name)}${p.host ? '<span class="pill acc">amfitrió</span>' : ""}${p.token === state.me ? '<span class="pill">tu</span>' : ""}</span>
      ${state.isHost && p.token !== state.me ? `<button class="ghost" style="width:auto;margin:0;padding:6px 10px;font-size:.8rem" data-act="kick" data-t="${p.token}">Treure</button>` : ""}</li>`).join("")}
    </ul>
  </div>
  <div class="card settings">
    <h2 style="margin-top:0">Mode de joc</h2>
    <div class="seg">
      <button class="${s.mode === "normal" ? "on" : ""}" data-set="mode" data-v="normal" ${dis}>Normal</button>
      <button class="${s.mode === "impostor" ? "on" : ""}" data-set="mode" data-v="impostor" ${dis}>Impostor 🕵️</button>
    </div>
    <div class="opt"><span>Vides ❤️</span><input type="number" min="1" max="10" id="s_lives" data-keep="no" value="${s.lives}" ${dis}/></div>
    <div class="opt"><span>Comodins 🛟</span><input type="number" min="0" max="5" id="s_comodins" data-keep="no" value="${s.comodins}" ${dis}/></div>
    <div class="opt"><span>Rondes per guanyar</span><input type="number" min="1" max="30" id="s_rounds" data-keep="no" value="${s.rounds}" ${dis}/></div>
    <div class="opt"><span>Preguntes picants 🌶️</span><input type="checkbox" id="s_picant" ${s.picant ? "checked" : ""} ${dis}/></div>
    <div class="opt"><span>Comprovació automàtica<br><span class="muted small">Cadascú escriu el número també al mòbil i l'app detecta els errors</span></span><input type="checkbox" id="s_auto" ${s.autoCheck ? "checked" : ""} ${dis}/></div>
  </div>
  ${state.isHost ? `<button class="big" data-act="start">Començar partida</button>` : `<p class="center muted">Esperant que l'amfitrió comenci la partida…</p>`}
  <button class="ghost" data-act="leave">${state.isHost ? "Tancar la sala" : "Sortir de la sala"}</button>
  <details class="card"><summary>Com es juga?</summary>${rulesHtml()}</details>`;
}

function boardLobbyView(s) {
  return `
  <h1 class="center">Your <span>Mind</span></h1>
  <div class="card center">
    <div class="huge">✍️</div>
    <b>Partida amb pissarres</b>
    <p class="muted small">Només juga aquest mòbil. Llegeix cada pregunta en veu alta, que tothom escrigui la resposta a la seva pissarra i, quan baixeu les pissarres, tu marques si perdeu una vida o gasteu un comodí.</p>
  </div>
  <div class="card settings">
    <h2 style="margin-top:0">Opcions</h2>
    <div class="opt"><span>Vides ❤️</span><input type="number" min="1" max="10" id="s_lives" data-keep="no" value="${s.lives}"/></div>
    <div class="opt"><span>Comodins 🛟</span><input type="number" min="0" max="5" id="s_comodins" data-keep="no" value="${s.comodins}"/></div>
    <div class="opt"><span>Rondes per guanyar</span><input type="number" min="1" max="30" id="s_rounds" data-keep="no" value="${s.rounds}"/></div>
    <div class="opt"><span>Preguntes picants 🌶️</span><input type="checkbox" id="s_picant" ${s.picant ? "checked" : ""}/></div>
  </div>
  <button class="big" data-act="start">Començar partida</button>
  <button class="ghost" data-act="leave">Tancar la partida</button>
  <details class="card"><summary>Com es juga?</summary>${rulesHtml()}</details>`;
}

function boardWritingView() {
  return `
    <div class="question"><span class="label">Llegiu-la en veu alta</span>${esc(state.round_.myQuestion)}</div>
    <p>✍️ Que tothom escrigui la resposta a la seva pissarra, <b>d'amagat</b>.</p>
    <button class="big ok" data-act="ready">Tothom ho té escrit ✅</button>
    <button class="ghost" data-act="skip">Canviar de pregunta</button>`;
}

function boardPlayingView() {
  const r = state.round_;
  return `
    <div class="question"><span class="label">Pregunta</span>${esc(r.mainQuestion)}</div>
    <h2>🤐 Baixeu les pissarres sense parlar</h2>
    <p class="small muted">De la més baixa a la més alta. Si algú la baixa quan un altre en tenia una de més baixa, perdeu una vida i les més baixes es descarten.</p>
    ${r.errors ? `<div class="banner bad">💥 ${r.errors} error${r.errors > 1 ? "s" : ""} aquesta ronda</div>` : ""}
    ${r.comodiHint ? `<div class="banner info">${esc(r.comodiHint)}</div>` : ""}
    <button class="big ok" data-act="boardDone">Ronda acabada ✅</button>
    <button class="bad" data-act="boardError">Error: perdem una vida ❤️</button>
    ${state.comodins > 0 ? `<button class="secondary" data-act="boardComodi">Gastem un comodí 🛟 (${state.comodins})</button>` : ""}`;
}

function writingView() {
  if (state.settings.pissarres) return boardWritingView();
  const r = state.round_;
  const ready = r.ready.includes(state.me);
  const waiting = r.waiting.map((t) => esc(nameOf(t)));
  let body;
  if (!r.participant) {
    body = `<p class="muted center">T'has unit a mitja ronda. Jugaràs a la següent.</p>`;
  } else if (!ready) {
    body = `
      <div class="question"><span class="label">La teva pregunta</span>${esc(r.myQuestion)}</div>
      <p>✍️ Escriu la resposta a la teva pissarra, <b>d'amagat</b>.</p>
      ${state.settings.autoCheck ? `<label for="num">Escriu-la també aquí (només la veu l'app)</label>
      <input id="num" type="text" inputmode="decimal" autocomplete="off" placeholder="El teu número" />` : ""}
      <button class="big ok" data-act="ready">Ja ho tinc ✅</button>`;
  } else {
    body = `
      <div class="question"><span class="label">La teva pregunta</span>${esc(r.myQuestion)}</div>
      <div class="banner ok">Llest! ${state.settings.autoCheck ? `Has escrit <b>${esc(r.myNumber)}</b>.` : ""} Esperant la resta…</div>
      <button class="ghost" data-act="unready">M'he equivocat, vull canviar-lo</button>`;
  }
  return `${body}
    <div class="card small"><b>${r.ready.length}/${r.ready.length + waiting.length}</b> llestos${waiting.length ? ` · falten: ${waiting.join(", ")}` : ""}</div>
    ${state.isHost ? `<button class="ghost" data-act="skip">Canviar de pregunta</button>` : ""}`;
}

function orderList(r) {
  const items = [];
  r.played.forEach((x) => items.push(`<li><span class="name">${esc(nameOf(x.token))}${x.byComodi ? ' <span class="pill">🛟</span>' : ""}</span><span class="num">${x.number ?? ""}</span></li>`));
  return items.length ? `<ol class="order">${items.join("")}</ol>` : `<p class="muted center">Encara no ha baixat ningú la pissarra.</p>`;
}

function playingView() {
  if (state.settings.pissarres) return boardPlayingView();
  const r = state.round_;
  const mine = r.remaining.includes(state.me);
  const votes = r.comodiVotes;
  const iVoted = votes?.includes(state.me);
  let impostorBanner = "";
  if (r.amImpostor) impostorBanner = `<div class="banner acc">🤫 La teva pregunta era una altra: <b>ets l'impostor!</b> Dissimula.</div>`;
  else if (r.hasImpostor) impostorBanner = `<div class="banner info">🕵️ Algú tenia una pregunta diferent… estigueu atents.</div>`;
  return `
    <div class="question"><span class="label">Llegiu-la en veu alta</span>${esc(r.mainQuestion)}</div>
    ${impostorBanner}
    ${r.lastError ? `<div class="banner bad">💥 ${esc(nameOf(r.lastError.by))} ha baixat un ${esc(r.lastError.number)}, però ${r.lastError.lower.map((l) => `${esc(nameOf(l.token))} tenia ${esc(l.number)}`).join(", ")}. −1 vida.</div>` : ""}
    ${r.comodiHint ? `<div class="banner info">${esc(r.comodiHint)}</div>` : ""}
    <h2>🤐 Ordre (sense parlar!)</h2>
    ${orderList(r)}
    ${r.discarded.length ? `<p class="small muted">Descartats: ${r.discarded.map((d) => `${esc(nameOf(d.token))} (${esc(d.number)})`).join(", ")}</p>` : ""}
    <p class="small muted">Queden: ${r.remaining.map((t) => esc(nameOf(t))).join(", ") || "ningú"}</p>
    ${mine ? `<button class="big" data-act="play">Baixo la pissarra! ⬇️</button>` : r.participant ? `<div class="banner ok">Ja has jugat. Mira els altres…</div>` : ""}
    ${votes ? `<div class="banner info">🛟 Proposta de comodí: ${votes.length}/${r.remaining.length} d'acord (${votes.map((t) => esc(nameOf(t))).join(", ")})</div>
      ${mine && !iVoted ? `<button class="secondary" data-act="comodi">Accepto el comodí</button>` : ""}
      <button class="ghost" data-act="cancelComodi">Cancel·lar comodí</button>`
      : state.comodins > 0 && mine ? `<button class="secondary" data-act="comodi">Proposar comodí 🛟 (${state.comodins})</button>` : ""}
    ${state.isHost && !state.settings.autoCheck ? `<button class="bad" data-act="manualError">Hi ha hagut un error (−1 vida)</button>` : ""}`;
}

function votingView() {
  const r = state.round_;
  const voted = r.myVote;
  return `
    <div class="question"><span class="label">La pregunta era</span>${esc(r.mainQuestion)}</div>
    ${r.amImpostor ? `<div class="banner acc">🤫 Ets l'impostor. Vota algú altre per despistar!</div>` : ""}
    <h2>🕵️ Qui és l'impostor?</h2>
    ${orderList(r)}
    ${r.participant ? state.players.filter((p) => p.token !== state.me && r.voters.includes(p.token)).map((p) => `
      <button class="${voted === p.token ? "ok" : "secondary"}" data-act="vote" data-t="${p.token}">${esc(p.name)}${voted === p.token ? " ✓" : ""}</button>`).join("") : ""}
    <p class="small muted center">${r.votes.length}/${r.voters.length} han votat</p>`;
}

function summary(r) {
  const nums = r.allNumbers;
  let html = "";
  if (r.impostor) {
    const caught = r.voteResult?.caught;
    html += `<div class="banner ${caught ? "ok" : "acc"}">${caught ? "🎯 L'heu caçat!" : "😈 L'impostor s'ha escapat!"} Era <b>${esc(nameOf(r.impostor))}</b>.<br><span class="small">La seva pregunta: “${esc(r.impostorQuestion)}”</span></div>`;
    if (r.voteResult) html += `<p class="small muted">Vots: ${Object.entries(r.voteResult.tally).map(([t, n]) => `${esc(nameOf(t))} ${n}`).join(" · ")}</p>`;
  }
  if (nums) {
    const sorted = Object.entries(nums).sort((a, b) => a[1] - b[1]);
    html += `<h2>Ordre correcte</h2><ol class="order">${sorted.map(([t, n]) => `<li><span class="name">${esc(nameOf(t))}${t === r.impostor ? " 🕵️" : ""}</span><span class="num">${esc(n)}</span></li>`).join("")}</ol>`;
  }
  return html;
}

function roundEndView() {
  const r = state.round_;
  return `
    <div class="center"><div class="huge">${r.errors ? "😅" : "🧠"}</div>
    <h2>${r.errors ? `Ronda superada amb ${r.errors} error${r.errors > 1 ? "s" : ""}` : "Ronda perfecta!"}</h2>
    ${r.reward ? `<div class="banner ok">🎁 Recompensa: ${esc(r.reward)}</div>` : ""}</div>
    <div class="question"><span class="label">Pregunta</span>${esc(r.mainQuestion)}</div>
    ${summary(r)}
    ${state.isHost ? `<button class="big" data-act="next">Següent pregunta ➡️</button>` : `<p class="center muted">Esperant l'amfitrió…</p>`}`;
}

function gameOverView() {
  const r = state.round_;
  const won = r?.result === "won";
  const imp = state.settings.mode === "impostor";
  return `
    <div class="center"><div class="huge">${won ? "🏆" : "💀"}</div>
    <h1>${won ? "Heu guanyat!" : "Sense vides…"}</h1>
    <p class="muted">${won ? `Heu superat les ${state.settings.rounds} rondes amb ${state.lives} vida${state.lives === 1 ? "" : "es"} de sobres.` : `Heu arribat a la ronda ${state.round} de ${state.settings.rounds}.`}</p></div>
    ${r ? `<div class="question"><span class="label">Última pregunta</span>${esc(r.mainQuestion)}</div>${summary(r)}` : ""}
    ${imp ? `<div class="card"><h2 style="margin-top:0">Marcador impostor</h2>
      <p>👥 Impostors caçats: <b>${state.groupScore}</b></p>
      <ul class="players">${state.players.filter((p) => p.impostorScore).map((p) => `<li>${esc(p.name)}<span class="pill acc">${p.impostorScore} escapada${p.impostorScore > 1 ? "es" : ""}</span></li>`).join("") || '<li class="muted">Cap impostor s\'ha escapat</li>'}</ul></div>` : ""}
    ${state.isHost ? `<button class="big" data-act="start">Tornar a jugar</button><button class="secondary" data-act="toLobby">Canviar opcions</button>` : `<p class="center muted">Esperant l'amfitrió…</p>`}
    <button class="ghost" data-act="leave">Sortir</button>`;
}

function readSettings() {
  const base = localSettings || state.settings;
  return {
    mode: base.mode,
    pissarres: !!base.pissarres,
    lives: document.getElementById("s_lives")?.value,
    comodins: document.getElementById("s_comodins")?.value,
    rounds: document.getElementById("s_rounds")?.value,
    picant: document.getElementById("s_picant")?.checked,
    autoCheck: document.getElementById("s_auto")?.checked ?? base.autoCheck,
  };
}

function bind() {
  $app.querySelectorAll("[data-act]").forEach((el) => el.addEventListener("click", () => act(el.dataset.act, el)));
  $app.querySelectorAll("[data-set]").forEach((el) =>
    el.addEventListener("click", () => {
      localSettings = { ...readSettings(), [el.dataset.set]: el.dataset.v };
      emit("settings", localSettings);
    })
  );
  $app.querySelectorAll(".settings input").forEach((el) =>
    el.addEventListener("change", () => {
      localSettings = readSettings();
      emit("settings", localSettings);
    })
  );
  const num = document.getElementById("num");
  num?.addEventListener("keydown", (e) => e.key === "Enter" && act("ready"));
}


function act(a, el) {
  const name = () => {
    const n = document.getElementById("name").value.trim();
    localStorage.setItem("ym_name", n);
    return n;
  };
  switch (a) {
    case "create": name(); askBoards = true; return render(state);
    case "boardsYes": askBoards = false; return createBoardGame(localStorage.getItem("ym_name") || "Amfitrió");
    case "boardsNo": {
      const n = localStorage.getItem("ym_name") || "";
      askBoards = false;
      if (!n) { render(state); return toast("Posa un nom"); }
      return createRoom(n);
    }
    case "boardsBack": askBoards = false; return render(state);
    case "join": return joinRoom(document.getElementById("code").value, name());
    case "share": {
      const url = shareUrl();
      if (navigator.share) navigator.share({ title: GAME_NAME, text: `Uneix-te a la sala ${state.code}`, url }).catch(() => {});
      else navigator.clipboard?.writeText(url).then(() => toast("Enllaç copiat"));
      return;
    }
    case "kick": {
      const c = conns.get(el.dataset.t);
      if (c) { try { c.send({ t: "kicked" }); } catch {} conns.delete(el.dataset.t); }
      return emit("kick", { target: el.dataset.t });
    }
    case "start": localSettings = null; return emit("start");
    case "leave":
      localSettings = null;
      history.replaceState(null, "", location.pathname);
      if (role === "host") return closeRoom();
      emit("leave");
      session.clear(); role = null; clearTimeout(retryTimer); setStatus("");
      return setState(null);
    case "cancelConnect":
      session.clear(); role = null; clearTimeout(retryTimer); hostConn?.close(); setStatus(""); return setState(null);
    case "ready": {
      const v = document.getElementById("num")?.value ?? "";
      if (state.settings.autoCheck && v.trim() === "") return toast("Escriu el número");
      return emit("ready", { number: v });
    }
    case "unready": return emit("unready");
    case "skip": return emit("skipQuestion");
    case "play": return emit("play");
    case "comodi": return emit("comodi");
    case "cancelComodi": return emit("cancelComodi");
    case "manualError": return emit("manualError");
    case "boardError": return emit("boardError");
    case "boardComodi": return emit("boardComodi");
    case "boardDone": return emit("boardDone");
    case "vote": return emit("vote", { target: el.dataset.t });
    case "next": return emit("nextRound");
    case "toLobby": return emit("toLobby");
  }
}

function shareUrl() { return `${location.origin}${location.pathname}?sala=${state.code}`; }

// Arrencada: recuperem la sessió si s'ha recarregat la pàgina
(function init() {
  const s = session.get();
  if (s?.role === "host") {
    const saved = JSON.parse(localStorage.getItem("ym_room") || "null");
    if (saved && saved.hostToken === token) return resumeHost(saved);
    session.clear();
  } else if (s?.role === "client") {
    role = "client";
    return connectClient();
  }
  render();
})();
