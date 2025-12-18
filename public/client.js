const socket = io();

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

// Top UI
const roomPill = document.getElementById("roomPill");
const timerPill = document.getElementById("timerPill");
const mpStatus = document.getElementById("mpStatus");
const logEl = document.getElementById("log");
const turnHint = document.getElementById("turnHint");
const weaknessText = document.getElementById("weaknessText");

// Multiplayer buttons
const createBtn = document.getElementById("createBtn");
const joinBtn = document.getElementById("joinBtn");
const quickBtn = document.getElementById("quickBtn");
const startBtn = document.getElementById("startBtn");
const roomInput = document.getElementById("roomInput");

// Mode switcher
const mode2v2Btn = document.getElementById("mode2v2");
const mode1v1Btn = document.getElementById("mode1v1");
const modeHelp = document.getElementById("modeHelp");
const mpHelp = document.getElementById("mpHelp");

// Selects
const roleSelect = document.getElementById("roleSelect");
const selectRoleBtn = document.getElementById("selectRoleBtn");
const targetSelect = document.getElementById("targetSelect");
const targetHint = document.getElementById("targetHint");

// Actions
const actionsWrap = document.getElementById("actions");
const actionButtons = Array.from(actionsWrap.querySelectorAll("button"));

let mySeat = null;
let roomCode = null;
let lastState = null;

// Selected mode BEFORE you create/join/quickmatch.
let selectedMode = "2v2";

const MAX_HP = 1000;
const MAX_ST = 100;

const TEAM_NAME = (t) => (t === 0 ? "A" : "B");

function seatsForMode(mode) {
  return mode === "1v1" ? [0, 1] : [0, 1, 2, 3];
}
function maxPlayersForMode(mode) {
  return mode === "1v1" ? 2 : 4;
}

// --------------------------
// Helpers
// --------------------------
function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function escapeHtml(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
}

function setBar(id, pct) {
  const el = document.getElementById(id);
  if (!el) return;
  el.style.width = `${clamp(pct, 0, 100)}%`;
}

function setText(id, txt) {
  const el = document.getElementById(id);
  if (el) el.textContent = txt;
}

function bySeat(state, seat) {
  return (state?.players || []).find((p) => p.seat === seat) || null;
}

function isMyTurn(state) {
  if (!state?.started || state?.over) return false;
  if (mySeat == null) return false;
  const me = bySeat(state, mySeat);
  if (!me || me.hp <= 0) return false;
  return state.turnSeat === mySeat;
}

function statusString(p) {
  if (!p) return "";
  const parts = [];

  if (p.guarding) parts.push("🛡️ Block ready");
  if (p.resting) parts.push("😴 Resting (vulnerable)");

  for (const s of p.statuses || []) {
    if (s.kind === "bleed") parts.push(`🩸 Bleed (${s.turns})`);
    if (s.kind === "burn") parts.push(`🔥 Burn (${s.turns})`);
    if (s.kind === "poison") parts.push(`☠️ Poison (${s.turns})`);
    if (s.kind === "stun") parts.push(`⚡ Stun (${s.turns})`);
    if (s.kind === "vulnerable") parts.push(`🎯 Vulnerable (${s.turns})`);
    if (s.kind === "evasion") parts.push(`💨 Evasion (${s.turns})`);
    if (s.kind === "shield") parts.push(`🧰 Gear (${s.turns})`);
    if (s.kind === "exposed") parts.push(`⚠️ Exposed (${s.turns})`);
  }

  return parts.join(" • ");
}

function renderLog(lines) {
  logEl.innerHTML = "";
  for (const item of lines || []) {
    const d = new Date(item.t);
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    const div = document.createElement("div");
    div.className = "line";
    div.innerHTML = `<b>${hh}:${mm}</b> ${escapeHtml(item.msg)}`;
    logEl.appendChild(div);
  }
  logEl.scrollTop = logEl.scrollHeight;
}

function roleNotes(role) {
  // No “magic/holy/arcane”. Only physical/tools + simple resist notes.
  switch (role) {
    case "Knight":
      return "Knight: tough armor. Slightly weak to 🔥 fire and ⚡ electric tools.";
    case "Alchemist":
      return "Alchemist: uses tools & mixtures. Resists 🔥 a bit, slightly weak to 🗡️ physical hits.";
    case "Ranger":
      return "Ranger: fast. Slightly weak to ⚡ electric tools.";
    case "Rogue":
      return "Rogue: sneaky. Weak to 🔥 fire.";
    case "Medic":
      return "Medic: supportive. Balanced defenses.";
    case "Barbarian":
      return "Barbarian: heavy hitter. Weak to 🔥 fire.";
    default:
      return "—";
  }
}

// --------------------------
// Preferred role (so it won't reset to Knight)
// --------------------------
function setPreferredRoleOnServer(role) {
  if (!role) return;
  socket.emit("set_preferred_role", { role });
}

// --------------------------
// Mode Switcher UI
// --------------------------
function setMode(mode) {
  selectedMode = mode === "1v1" ? "1v1" : "2v2";

  if (mode2v2Btn && mode1v1Btn) {
    mode2v2Btn.classList.toggle("active", selectedMode === "2v2");
    mode1v1Btn.classList.toggle("active", selectedMode === "1v1");
  }

  if (modeHelp) {
    modeHelp.textContent =
      selectedMode === "1v1"
        ? "1v1 needs 2 players total."
        : "2v2 needs 4 players total (2 per team).";
  }
  if (mpHelp) {
    mpHelp.textContent =
      selectedMode === "1v1"
        ? "Create Room gives a code. 1 other person joins with the same code."
        : "Create Room gives a code. 3 other people join with the same code.";
  }

  if (!lastState) {
    const need = maxPlayersForMode(selectedMode);
    turnHint.textContent = `Pick a mode, then create / join a room. (${need} players needed)`;
  }

  applyHudVisibility(selectedMode);
  updateTargetOptions(lastState || { mode: selectedMode, players: [] });
}

if (mode2v2Btn) mode2v2Btn.addEventListener("click", () => setMode("2v2"));
if (mode1v1Btn) mode1v1Btn.addEventListener("click", () => setMode("1v1"));

// Initialize
setMode("2v2");

// --------------------------
// Move mapping + labels (HALAL-FRIENDLY)
// --------------------------
function moveKeyFor(role, action) {
  if (!role) return null;
  if (action === "block") return "block";
  if (action === "rest") return "rest";

  if (role === "Knight") {
    if (action === "normal") return "knight_normal";
    if (action === "ability1") return "triple_slash";
    if (action === "ability2") return "dash_attack";
  }

  if (role === "Alchemist") {
    if (action === "normal") return "alchemist_normal";
    if (action === "ability1") return "oil_bomb";
    if (action === "ability2") return "taser_strike";
  }

  if (role === "Ranger") {
    if (action === "normal") return "ranger_normal";
    if (action === "ability1") return "poison_arrow";
    if (action === "ability2") return "snipe_shot";
  }

  if (role === "Rogue") {
    if (action === "normal") return "rogue_normal";
    if (action === "ability1") return "backstab";
    if (action === "ability2") return "smoke_bomb";
  }

  if (role === "Medic") {
    if (action === "normal") return "medic_normal";
    if (action === "ability1") return "first_aid";
    if (action === "ability2") return "protective_gear";
  }

  if (role === "Barbarian") {
    if (action === "normal") return "barb_normal";
    if (action === "ability1") return "cleave";
    if (action === "ability2") return "rage_smash";
  }

  return null;
}

function costsFor(role) {
  switch (role) {
    case "Knight": return { ability1: 20, ability2: 30 };
    case "Alchemist": return { ability1: 25, ability2: 30 };
    case "Ranger": return { ability1: 20, ability2: 30 };
    case "Rogue": return { ability1: 25, ability2: 20 };
    case "Medic": return { ability1: 25, ability2: 20 };
    case "Barbarian": return { ability1: 30, ability2: 35 };
    default: return { ability1: 999, ability2: 999 };
  }
}

function labelButtonsFor(role) {
  const labels = {
    Knight: {
      normal: "Normal Attack (50)",
      ability1: "Triple Slashes (125 + Bleed) -20",
      ability2: "Dash Attack (200) -30",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
    Alchemist: {
      normal: "Sling Shot (35)",
      ability1: "Oil Bomb (200 + Burn) -25",
      ability2: "Taser Strike (50 + Stun) -30",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
    Ranger: {
      normal: "Normal Shot (40)",
      ability1: "Poison Arrow (140 + Poison) -20",
      ability2: "Snipe Shot (220, pierce block) -30",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
    Rogue: {
      normal: "Quick Strike (45)",
      ability1: "Backstab (170 + Vulnerable) -25",
      ability2: "Smoke Bomb (Evasion buff) -20",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
    Medic: {
      normal: "Baton Strike (30)",
      ability1: "First Aid (+220 to ally) -25",
      ability2: "Protective Gear (ally damage reduce) -20",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
    Barbarian: {
      normal: "Normal Attack (65)",
      ability1: "Cleave (140 to all enemies) -30",
      ability2: "Rage Smash (240, self Exposed) -35",
      block: "Block (chance half damage)",
      rest: "Rest (+35 stamina, vulnerable)",
    },
  };

  for (const btn of actionButtons) {
    const act = btn.dataset.action;
    btn.textContent = labels[role]?.[act] ?? btn.textContent;
  }
}

// --------------------------
// HUD visibility for 1v1 vs 2v2
// --------------------------
function applyHudVisibility(mode) {
  const showAll = mode !== "1v1";
  const p2 = document.getElementById("p2Card");
  const p3 = document.getElementById("p3Card");
  if (p2) p2.style.display = showAll ? "" : "none";
  if (p3) p3.style.display = showAll ? "" : "none";
}

// --------------------------
// Target dropdown handling
// --------------------------
function updateTargetOptions(state) {
  if (!targetSelect) return;

  const mode = state?.mode || selectedMode;
  const allowedSeats = seatsForMode(mode);
  const old = targetSelect.value;

  targetSelect.innerHTML = "";
  const optAuto = document.createElement("option");
  optAuto.value = "";
  optAuto.textContent = "Auto target";
  targetSelect.appendChild(optAuto);

  for (let seat = 0; seat <= 3; seat++) {
    const p = bySeat(state, seat);
    const o = document.createElement("option");
    o.value = String(seat);

    const seatAllowed = allowedSeats.includes(seat);
    if (!seatAllowed) {
      o.textContent = `Seat ${seat} (not in ${mode})`;
      o.disabled = true;
      targetSelect.appendChild(o);
      continue;
    }

    if (!p) {
      o.textContent = `Seat ${seat} (empty)`;
      o.disabled = true;
    } else {
      const down = p.hp <= 0 ? " — DOWN" : "";
      o.textContent = `Seat ${seat} — ${p.role} (Team ${TEAM_NAME(p.team)})${down}`;
      o.disabled = p.hp <= 0;
    }

    targetSelect.appendChild(o);
  }

  if ([...targetSelect.options].some((o) => o.value === old && !o.disabled)) {
    targetSelect.value = old;
  } else {
    targetSelect.value = "";
  }
}

function getTargetSeat() {
  const v = (targetSelect?.value ?? "").trim();
  if (v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function updateTargetHint(state) {
  const me = mySeat == null ? null : bySeat(state, mySeat);
  if (!me) {
    targetHint.textContent = "Pick a target (or auto).";
    return;
  }

  const ts = getTargetSeat();
  if (ts == null) {
    targetHint.textContent = "Auto: attacks choose an enemy; First Aid / Gear choose an ally.";
    return;
  }

  const t = bySeat(state, ts);
  if (!t) {
    targetHint.textContent = "That seat is empty.";
    return;
  }

  const rel = t.team === me.team ? "ALLY" : "ENEMY";
  targetHint.textContent = `Selected: Seat ${ts} — ${t.role} (${rel})`;
}

// --------------------------
// Multiplayer controls
// --------------------------
createBtn.addEventListener("click", () => {
  const role = roleSelect?.value || "Knight";
  setPreferredRoleOnServer(role);
  socket.emit("create_room", { role, mode: selectedMode });
});

joinBtn.addEventListener("click", () => {
  const code = (roomInput.value || "").toUpperCase().trim();
  if (!code) return;
  const role = roleSelect?.value || "Knight";
  setPreferredRoleOnServer(role);
  socket.emit("join_room", { code, role });
});

quickBtn.addEventListener("click", () => {
  const role = roleSelect?.value || "Knight";
  setPreferredRoleOnServer(role);
  socket.emit("quick_match", { mode: selectedMode, role });
});

startBtn.addEventListener("click", () => {
  if (!roomCode) return;
  socket.emit("start_game", { code: roomCode });
});

selectRoleBtn.addEventListener("click", () => {
  const role = roleSelect?.value;
  if (!role) return;

  // always set preference (works before queue)
  setPreferredRoleOnServer(role);

  // if in room, apply to seat too
  if (roomCode) socket.emit("select_role", { code: roomCode, role });
});

roleSelect.addEventListener("change", () => {
  const role = roleSelect?.value;
  if (!role) return;
  setPreferredRoleOnServer(role);
  weaknessText.textContent = roleNotes(role);
  labelButtonsFor(role);
});

targetSelect.addEventListener("change", () => {
  if (lastState) updateTargetHint(lastState);
});

// Actions
actionsWrap.addEventListener("click", (e) => {
  const btn = e.target.closest("button");
  if (!btn || btn.disabled) return;
  if (!lastState || !roomCode) return;

  const me = bySeat(lastState, mySeat);
  if (!me) return;

  const action = btn.dataset.action;
  const key = moveKeyFor(me.role, action);
  if (!key) return;

  const targetSeat = getTargetSeat();
  const payload = { code: roomCode, key };
  if (typeof targetSeat === "number") payload.targetSeat = targetSeat;

  socket.emit("action", payload);
});

// --------------------------
// Socket events
// --------------------------
socket.on("hello", ({ id }) => {
  mpStatus.textContent = `Connected as ${id.slice(0, 6)}…`;
  // set initial preferred role to whatever dropdown shows
  setPreferredRoleOnServer(roleSelect?.value || "Knight");
  weaknessText.textContent = roleNotes(roleSelect?.value || "Knight");
  labelButtonsFor(roleSelect?.value || "Knight");
});

socket.on("preferred_role_set", ({ role }) => {
  // optional debug/status (don’t spam)
  // mpStatus.textContent = `Preferred role set: ${role}`;
});

socket.on("queued", ({ needed, have, mode } = {}) => {
  mpStatus.textContent = `Queued for ${mode || selectedMode}… (${have || 1}/${needed || maxPlayersForMode(selectedMode)})`;
});

socket.on("room_created", ({ code, youSeat, yourRole, mode }) => {
  roomCode = code;
  mySeat = youSeat;
  if (mode) selectedMode = mode;

  roomPill.textContent = `Room: ${code} (${mode || selectedMode})`;
  mpStatus.textContent = `Room created (${mode || selectedMode}). You are Seat ${youSeat} (${yourRole}). Waiting for others…`;

  roleSelect.value = yourRole;
  labelButtonsFor(yourRole);
  weaknessText.textContent = roleNotes(yourRole);

  disableAllActions();
  applyHudVisibility(mode || selectedMode);
  updateTargetOptions({ mode: mode || selectedMode, players: [] });
});

socket.on("room_joined", ({ code, youSeat, yourRole, mode }) => {
  roomCode = code;
  mySeat = youSeat;
  if (mode) selectedMode = mode;

  roomPill.textContent = `Room: ${code} (${mode || selectedMode})`;
  mpStatus.textContent = `Joined room (${mode || selectedMode}). You are Seat ${youSeat} (${yourRole}).`;

  roleSelect.value = yourRole;
  labelButtonsFor(yourRole);
  weaknessText.textContent = roleNotes(yourRole);

  disableAllActions();
  applyHudVisibility(mode || selectedMode);
});

socket.on("player_joined", ({ seat, role, team }) => {
  mpStatus.textContent = `Player joined: Seat ${seat} (${role}) Team ${TEAM_NAME(team)}.`;
});

socket.on("room_error", (msg) => {
  mpStatus.textContent = `Room error: ${msg}`;
});

socket.on("action_error", (msg) => {
  mpStatus.textContent = `Action blocked: ${msg}`;
});

socket.on("state", ({ youSeat, state }) => {
  mySeat = youSeat;
  lastState = state;
  roomCode = state.code;

  if (state.mode) selectedMode = state.mode;

  applyHudVisibility(state.mode || selectedMode);

  updateTargetOptions(state);
  updateTargetHint(state);

  const me = bySeat(state, mySeat);
  if (me) {
    labelButtonsFor(me.role);
    weaknessText.textContent = roleNotes(me.role);
    if (roleSelect.value !== me.role) roleSelect.value = me.role;
  }

  const need = maxPlayersForMode(state.mode || selectedMode);
  if (!state.started) {
    turnHint.textContent = `Waiting for players… (${need} needed for ${state.mode || selectedMode})`;
  }

  renderUI(state);
});

// --------------------------
// UI Rendering
// --------------------------
function renderPlayerCard(seat, p) {
  const roleId = `p${seat}Role`;
  const hpTextId = `p${seat}HpText`;
  const stTextId = `p${seat}StText`;
  const hpBarId = `p${seat}HpBar`;
  const stBarId = `p${seat}StBar`;
  const statusesId = `p${seat}Statuses`;
  const teamId = `p${seat}Team`;
  const nameId = `p${seat}Name`;

  setText(nameId, `Seat ${seat}${seat === mySeat ? " (You)" : ""}`);

  if (!p) {
    setText(roleId, "—");
    setText(teamId, "Team —");
    setText(hpTextId, "—");
    setText(stTextId, "—");
    setBar(hpBarId, 0);
    setBar(stBarId, 0);
    setText(statusesId, "");
    return;
  }

  setText(roleId, p.role);
  setText(teamId, `Team ${TEAM_NAME(p.team)}${p.hp <= 0 ? " • DOWN" : ""}`);

  setText(hpTextId, `${p.hp}/${MAX_HP}`);
  setText(stTextId, `${p.stamina}/${MAX_ST}`);

  setBar(hpBarId, (p.hp / MAX_HP) * 100);
  setBar(stBarId, (p.stamina / MAX_ST) * 100);

  setText(statusesId, statusString(p));
}

function disableAllActions() {
  for (const btn of actionButtons) btn.disabled = true;
}

function renderUI(state) {
  const mode = state.mode || selectedMode;
  const seats = seatsForMode(mode);

  for (let seat = 0; seat <= 3; seat++) {
    if (!seats.includes(seat)) continue;
    renderPlayerCard(seat, bySeat(state, seat));
  }

  renderLog(state.log || []);

  if (!state.started) {
    timerPill.textContent = "—";
    disableAllActions();
    return;
  }

  if (state.over) {
    timerPill.textContent = "Game over";
    const winner = state.winnerTeam != null ? `Team ${TEAM_NAME(state.winnerTeam)} wins!` : "Game over.";
    turnHint.textContent = winner;
    disableAllActions();
    return;
  }

  const actor = bySeat(state, state.turnSeat);
  const yourTurn = isMyTurn(state);

  if (!actor) {
    turnHint.textContent = "Turn advancing…";
    disableAllActions();
  } else {
    turnHint.textContent = yourTurn
      ? "Your turn! Choose an action."
      : `Opponent turn: Seat ${actor.seat} (${actor.role})`;

    for (const btn of actionButtons) btn.disabled = !yourTurn;

    if (yourTurn) {
      const me = bySeat(state, mySeat);
      if (me) {
        const costs = costsFor(me.role);
        for (const btn of actionButtons) {
          const a = btn.dataset.action;
          const cost = costs[a] ?? 0;
          if (cost > 0 && me.stamina < cost) btn.disabled = true;
        }
      }
    }
  }

  const msLeft = Math.max(0, (state.turnEndsAt || 0) - Date.now());
  timerPill.textContent = `Turn timer: ${Math.ceil(msLeft / 1000)}s`;
}

// --------------------------
// Canvas Drawing (simple 2D)
// --------------------------
function drawBackground() {
  const w = canvas.width, h = canvas.height;

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#0b1b45");
  g.addColorStop(0.55, "#163b69");
  g.addColorStop(1, "#1f5a74");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  ctx.globalAlpha = 0.9;
  ctx.beginPath();
  ctx.arc(740, 70, 34, 0, Math.PI * 2);
  ctx.fillStyle = "rgba(255,255,255,0.6)";
  ctx.fill();
  ctx.globalAlpha = 1;

  function mountain(x, baseY, width, height, shade) {
    ctx.beginPath();
    ctx.moveTo(x, baseY);
    ctx.lineTo(x + width * 0.5, baseY - height);
    ctx.lineTo(x + width, baseY);
    ctx.closePath();
    ctx.fillStyle = shade;
    ctx.fill();
  }
  mountain(40, 240, 360, 170, "rgba(16, 40, 60, 0.9)");
  mountain(260, 250, 440, 210, "rgba(12, 30, 48, 0.9)");
  mountain(560, 240, 360, 170, "rgba(18, 46, 68, 0.9)");

  const fg = ctx.createLinearGradient(0, 250, 0, h);
  fg.addColorStop(0, "#2a8c4a");
  fg.addColorStop(1, "#1f6f3b");
  ctx.fillStyle = fg;
  ctx.fillRect(0, 250, w, h - 250);

  ctx.strokeStyle = "rgba(255,255,255,0.10)";
  ctx.beginPath();
  ctx.moveTo(0, 250);
  ctx.lineTo(w, 250);
  ctx.stroke();
}

function drawStatusIcons(x, y, statuses) {
  const icons = [];
  for (const s of statuses || []) {
    if (s.kind === "bleed") icons.push("🩸");
    if (s.kind === "burn") icons.push("🔥");
    if (s.kind === "poison") icons.push("☠️");
    if (s.kind === "stun") icons.push("⚡");
    if (s.kind === "vulnerable") icons.push("🎯");
    if (s.kind === "evasion") icons.push("💨");
    if (s.kind === "shield") icons.push("🧰");
    if (s.kind === "exposed") icons.push("⚠️");
  }
  if (!icons.length) return;
  ctx.font = "18px system-ui";
  ctx.textAlign = "center";
  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.fillText(icons.join(" "), x, y);
}

function drawCharacter(x, y, p, highlight, selectedTarget) {
  if (!p) return;

  ctx.globalAlpha = 0.25;
  ctx.beginPath();
  ctx.ellipse(x, y + 82, 66, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = "#000";
  ctx.fill();
  ctx.globalAlpha = 1;

  if (highlight) {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = "rgba(251,191,36,0.9)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(x, y + 78, 78, 20, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  if (selectedTarget) {
    ctx.globalAlpha = 0.9;
    ctx.strokeStyle = "rgba(74,222,128,0.9)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.ellipse(x, y + 78, 90, 24, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1;
  }

  if (p.hp <= 0) ctx.globalAlpha = 0.35;

  const role = p.role;

  if (role === "Knight") {
    ctx.fillStyle = "#b8c0cc";
    ctx.fillRect(x - 34, y + 6, 68, 82);
    ctx.fillStyle = "#c9d3df";
    ctx.fillRect(x - 26, y - 34, 52, 38);
    ctx.fillStyle = "#233042";
    ctx.fillRect(x - 16, y - 18, 32, 10);
    ctx.fillStyle = "#e3e9f3";
    ctx.fillRect(x + 44, y + 10, 8, 72);
    ctx.fillStyle = "#f4d35e";
    ctx.fillRect(x + 38, y + 62, 20, 8);
  } else if (role === "Alchemist") {
    // tool-user look
    ctx.fillStyle = "#4f7cff";
    ctx.fillRect(x - 32, y + 18, 64, 70);
    ctx.fillStyle = "#2c4bb0";
    ctx.beginPath();
    ctx.moveTo(x - 32, y + 18);
    ctx.lineTo(x, y - 40);
    ctx.lineTo(x + 32, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f3d2b3";
    ctx.fillRect(x - 14, y - 6, 28, 24);
    ctx.fillStyle = "#6b7280";
    ctx.fillRect(x - 56, y - 8, 10, 108);
    ctx.fillStyle = "#9ff1ff";
    ctx.beginPath();
    ctx.arc(x - 51, y - 16, 10, 0, Math.PI * 2);
    ctx.fill();
  } else if (role === "Ranger") {
    ctx.fillStyle = "#2f7a3a";
    ctx.fillRect(x - 30, y + 18, 60, 70);
    ctx.fillStyle = "#1f5a2b";
    ctx.beginPath();
    ctx.moveTo(x - 30, y + 18);
    ctx.lineTo(x, y - 32);
    ctx.lineTo(x + 30, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f3d2b3";
    ctx.fillRect(x - 12, y - 2, 24, 20);
    ctx.strokeStyle = "rgba(255,255,255,0.8)";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(x + 52, y + 44, 28, -Math.PI / 2, Math.PI / 2);
    ctx.stroke();
    ctx.lineWidth = 1;
  } else if (role === "Rogue") {
    ctx.fillStyle = "#2b2b35";
    ctx.fillRect(x - 30, y + 18, 60, 70);
    ctx.fillStyle = "#1a1a22";
    ctx.beginPath();
    ctx.moveTo(x - 30, y + 18);
    ctx.lineTo(x, y - 34);
    ctx.lineTo(x + 30, y + 18);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = "#f3d2b3";
    ctx.fillRect(x - 12, y - 2, 24, 20);
    ctx.fillStyle = "#cfd6e3";
    ctx.fillRect(x + 40, y + 40, 6, 34);
    ctx.fillRect(x - 46, y + 40, 6, 34);
  } else if (role === "Medic") {
    ctx.fillStyle = "#dbeafe";
    ctx.fillRect(x - 30, y + 18, 60, 70);
    ctx.fillStyle = "#ef4444";
    ctx.fillRect(x - 10, y + 18, 20, 70);
    ctx.fillStyle = "#f3d2b3";
    ctx.fillRect(x - 12, y - 2, 24, 20);
    ctx.fillStyle = "rgba(255,255,255,0.9)";
    ctx.fillRect(x - 44, y + 44, 18, 18); // med pack
    ctx.fillStyle = "rgba(239,68,68,0.9)";
    ctx.fillRect(x - 37, y + 48, 4, 10);
    ctx.fillRect(x - 41, y + 52, 12, 4);
  } else if (role === "Barbarian") {
    ctx.fillStyle = "#8b5a2b";
    ctx.fillRect(x - 36, y + 12, 72, 76);
    ctx.fillStyle = "#f3d2b3";
    ctx.fillRect(x - 14, y - 6, 28, 24);
    ctx.fillStyle = "#9a6b3d";
    ctx.fillRect(x + 44, y + 16, 8, 80);
    ctx.fillStyle = "#cfd6e3";
    ctx.fillRect(x + 34, y + 18, 28, 18);
  } else {
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.fillRect(x - 30, y + 18, 60, 70);
  }

  ctx.fillStyle = "rgba(255,255,255,0.92)";
  ctx.font = "bold 14px system-ui";
  ctx.textAlign = "center";
  const downTxt = p.hp <= 0 ? " (DOWN)" : "";
  ctx.fillText(`Seat ${p.seat} • ${p.role}${downTxt}`, x, y - 62);
  ctx.fillText(`${p.hp} HP`, x, y - 44);

  drawStatusIcons(x, y - 22, p.statuses);

  ctx.globalAlpha = 1;
}

function drawTurnBanner(state) {
  const w = canvas.width;
  ctx.save();
  ctx.globalAlpha = 0.9;
  ctx.fillStyle = "rgba(0,0,0,0.25)";
  ctx.fillRect(0, 0, w, 34);
  ctx.globalAlpha = 1;
  ctx.font = "bold 14px system-ui";
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  ctx.textAlign = "left";

  if (!state?.started) {
    const need = maxPlayersForMode(state?.mode || selectedMode);
    ctx.fillText(`Waiting for players… (${need} needed)`, 12, 22);
  } else if (state?.over) {
    const winner = state.winnerTeam != null ? `Team ${TEAM_NAME(state.winnerTeam)}` : "—";
    ctx.fillText(`Game Over — Winner: ${winner}`, 12, 22);
  } else {
    const actor = bySeat(state, state.turnSeat);
    const yours = mySeat === state.turnSeat;
    ctx.fillText(`${yours ? "Your turn" : "Opponent turn"} — Seat ${actor?.seat ?? "?"} (${actor?.role ?? "—"})`, 12, 22);
  }

  ctx.restore();
}

function loop() {
  drawBackground();

  const state = lastState;
  if (state) {
    const mode = state.mode || selectedMode;

    const pos1v1 = {
      0: { x: 250, y: 285 },
      1: { x: 650, y: 285 },
    };
    const pos2v2 = {
      0: { x: 210, y: 230 },
      1: { x: 210, y: 305 },
      2: { x: 690, y: 230 },
      3: { x: 690, y: 305 },
    };

    const pos = mode === "1v1" ? pos1v1 : pos2v2;

    const selectedSeat = getTargetSeat();

    for (const seat of Object.keys(pos)) {
      const s = Number(seat);
      const p = bySeat(state, s);
      const highlight = state.started && !state.over && state.turnSeat === s;
      const isTarget = selectedSeat != null && selectedSeat === s;
      drawCharacter(pos[s].x, pos[s].y, p, highlight, isTarget);
    }

    drawTurnBanner(state);

    if (state.started && !state.over && state.turnEndsAt) {
      const msLeft = Math.max(0, state.turnEndsAt - Date.now());
      timerPill.textContent = `Turn timer: ${Math.ceil(msLeft / 1000)}s`;
    }
  }

  requestAnimationFrame(loop);
}
loop();
