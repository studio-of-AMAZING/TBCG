const path = require("path");
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);

app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;

// --------------------
// Modes
// --------------------
const MODES = {
  ONE_VS_ONE: "1v1",
  TWO_VS_TWO: "2v2",
};
const DEFAULT_MODE = MODES.TWO_VS_TWO;

// Seats:
// 1v1: 0 vs 1
// 2v2: Team A = seats 0,1  | Team B = seats 2,3
const SEAT_ORDER = {
  [MODES.ONE_VS_ONE]: [0, 1],
  [MODES.TWO_VS_TWO]: [0, 2, 1, 3], // fills A1, B1, A2, B2
};

// --------------------
// Game tuning
// --------------------
const TURN_MS = 20000;
const REST_GAIN = 35;
const MAX_HP = 1000;
const MAX_STAMINA = 100;

const TEAM_A = 0;
const TEAM_B = 1;

function teamForSeat(mode, seat) {
  if (mode === MODES.ONE_VS_ONE) return seat === 0 ? TEAM_A : TEAM_B;
  return seat <= 1 ? TEAM_A : TEAM_B;
}

// --------------------
// Characters / Roles (Halal-friendly)
// --------------------
const ROLES = {
  KNIGHT: "Knight",
  ALCHEMIST: "Alchemist", // no magic: tools/chemistry
  RANGER: "Ranger",
  ROGUE: "Rogue",
  MEDIC: "Medic",         // no "holy" anything
  BARBARIAN: "Barbarian",
};

// --------------------
// Moves (Halal-friendly names)
// --------------------
const MOVES = {
  // Shared
  BLOCK: { key: "block", name: "Block", stamina: 0 },
  REST: { key: "rest", name: "Rest", stamina: 0 },

  // Knight
  KNIGHT_NORMAL: { key: "knight_normal", name: "Normal Attack", dmg: 50, stamina: 0, type: "physical" },
  TRIPLE_SLASH: {
    key: "triple_slash",
    name: "Triple Slashes",
    dmg: 125,
    stamina: 20,
    type: "physical",
    statusTarget: { kind: "bleed", dmg: 5, turns: 3 },
  },
  DASH_ATTACK: { key: "dash_attack", name: "Dash Attack", dmg: 200, stamina: 30, type: "physical" },

  // Alchemist (replaces wizard; no magic)
  ALCHEMIST_NORMAL: { key: "alchemist_normal", name: "Sling Shot", dmg: 35, stamina: 0, type: "physical" },
  OIL_BOMB: {
    key: "oil_bomb",
    name: "Oil Bomb",
    dmg: 200,
    stamina: 25,
    type: "fire",
    statusTarget: { kind: "burn", dmg: 10, turns: 2 },
  },
  TASER_STRIKE: {
    key: "taser_strike",
    name: "Taser Strike",
    dmg: 50,
    stamina: 30,
    type: "electric",
    statusTarget: { kind: "stun", turns: 1 },
  },

  // Ranger
  RANGER_NORMAL: { key: "ranger_normal", name: "Normal Shot", dmg: 40, stamina: 0, type: "physical" },
  POISON_ARROW: {
    key: "poison_arrow",
    name: "Poison Arrow",
    dmg: 140,
    stamina: 20,
    type: "physical",
    statusTarget: { kind: "poison", dmg: 8, turns: 3 },
  },
  SNIPE_SHOT: { key: "snipe_shot", name: "Snipe Shot", dmg: 220, stamina: 30, type: "physical", pierce: true },

  // Rogue
  ROGUE_NORMAL: { key: "rogue_normal", name: "Quick Strike", dmg: 45, stamina: 0, type: "physical" },
  BACKSTAB: {
    key: "backstab",
    name: "Backstab",
    dmg: 170,
    stamina: 25,
    type: "physical",
    statusTarget: { kind: "vulnerable", mult: 1.15, turns: 2 },
  },
  SMOKE_BOMB: {
    key: "smoke_bomb",
    name: "Smoke Bomb",
    stamina: 20,
    statusSelf: { kind: "evasion", bonus: 0.25, turns: 2 },
  },

  // Medic (replaces cleric; no holy)
  MEDIC_NORMAL: { key: "medic_normal", name: "Baton Strike", dmg: 30, stamina: 0, type: "physical" },
  FIRST_AID: { key: "first_aid", name: "First Aid", stamina: 25, heal: 220, targetTeam: "ally" },
  PROTECTIVE_GEAR: {
    key: "protective_gear",
    name: "Protective Gear",
    stamina: 20,
    statusTarget: { kind: "shield", reduce: 80, turns: 2 },
    targetTeam: "ally",
  },

  // Barbarian
  BARB_NORMAL: { key: "barb_normal", name: "Normal Attack", dmg: 65, stamina: 0, type: "physical" },
  CLEAVE: { key: "cleave", name: "Cleave", dmg: 140, stamina: 30, type: "physical", aoe: "enemies" },
  RAGE_SMASH: {
    key: "rage_smash",
    name: "Rage Smash",
    dmg: 240,
    stamina: 35,
    type: "physical",
    statusSelf: { kind: "exposed", mult: 1.2, turns: 1 },
  },
};

const ROLE_MOVESETS = {
  [ROLES.KNIGHT]: [MOVES.KNIGHT_NORMAL, MOVES.TRIPLE_SLASH, MOVES.DASH_ATTACK, MOVES.BLOCK, MOVES.REST],
  [ROLES.ALCHEMIST]: [MOVES.ALCHEMIST_NORMAL, MOVES.OIL_BOMB, MOVES.TASER_STRIKE, MOVES.BLOCK, MOVES.REST],
  [ROLES.RANGER]: [MOVES.RANGER_NORMAL, MOVES.POISON_ARROW, MOVES.SNIPE_SHOT, MOVES.BLOCK, MOVES.REST],
  [ROLES.ROGUE]: [MOVES.ROGUE_NORMAL, MOVES.BACKSTAB, MOVES.SMOKE_BOMB, MOVES.BLOCK, MOVES.REST],
  [ROLES.MEDIC]: [MOVES.MEDIC_NORMAL, MOVES.FIRST_AID, MOVES.PROTECTIVE_GEAR, MOVES.BLOCK, MOVES.REST],
  [ROLES.BARBARIAN]: [MOVES.BARB_NORMAL, MOVES.CLEAVE, MOVES.RAGE_SMASH, MOVES.BLOCK, MOVES.REST],
};

// Damage-type multipliers (no arcane/holy)
const RESISTS = {
  [ROLES.KNIGHT]:    { physical: 0.95, fire: 1.2,  electric: 1.05 },
  [ROLES.ALCHEMIST]: { physical: 1.1,  fire: 0.9,  electric: 1.0 },
  [ROLES.RANGER]:    { physical: 0.95, fire: 1.0,  electric: 1.15 },
  [ROLES.ROGUE]:     { physical: 1.0,  fire: 1.2,  electric: 1.0 },
  [ROLES.MEDIC]:     { physical: 1.05, fire: 1.0,  electric: 1.0 },
  [ROLES.BARBARIAN]: { physical: 0.9,  fire: 1.15, electric: 1.0 },
};

const BASE_STATS = {
  [ROLES.KNIGHT]: { speed: 10, defense: 30, attack: 50 },
  [ROLES.ALCHEMIST]: { speed: 12, defense: 20, attack: 35 },
  [ROLES.RANGER]: { speed: 14, defense: 18, attack: 40 },
  [ROLES.ROGUE]: { speed: 16, defense: 16, attack: 45 },
  [ROLES.MEDIC]: { speed: 9, defense: 24, attack: 30 },
  [ROLES.BARBARIAN]: { speed: 8, defense: 28, attack: 65 },
};

// --------------------
// Utilities
// --------------------
function clamp(n, lo, hi) {
  return Math.max(lo, Math.min(hi, n));
}

function makeRoomCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 5; i++) out += alphabet[Math.floor(Math.random() * alphabet.length)];
  return out;
}

function safeMode(input) {
  if (input === MODES.ONE_VS_ONE || input === MODES.TWO_VS_TWO) return input;
  return DEFAULT_MODE;
}

function safeRole(input) {
  const roles = Object.values(ROLES);
  return roles.includes(input) ? input : ROLES.KNIGHT;
}

// remember preferred role per socket
function setPreferredRole(socket, roleMaybe) {
  const r = safeRole(roleMaybe || socket.data?.preferredRole || ROLES.KNIGHT);
  socket.data.preferredRole = r;
  return r;
}

function mkPlayer(socketId, role, seat, mode) {
  return {
    id: socketId,
    seat,
    team: teamForSeat(mode, seat),
    role,
    hp: MAX_HP,
    stamina: MAX_STAMINA,
    guarding: false,
    resting: false,
    statuses: [],
    stats: { ...(BASE_STATS[role] || { speed: 10, defense: 20, attack: 35 }) },
  };
}

function addLog(room, msg) {
  room.log.push({ t: Date.now(), msg });
  if (room.log.length > 200) room.log.shift();
}

function getPlayer(room, seat) {
  return room.players.find((p) => p.seat === seat);
}

function alivePlayers(room) {
  return room.players.filter((p) => p.hp > 0);
}

function alivePlayersOnTeam(room, team) {
  return room.players.filter((p) => p.team === team && p.hp > 0);
}

function aliveEnemies(room, actor) {
  return room.players.filter((p) => p.team !== actor.team && p.hp > 0);
}

function aliveAllies(room, actor) {
  return room.players.filter((p) => p.team === actor.team && p.hp > 0);
}

function nextOpenSeat(room) {
  const order = SEAT_ORDER[room.mode] || SEAT_ORDER[DEFAULT_MODE];
  for (const seat of order) {
    if (!room.players.some((p) => p.seat === seat)) return seat;
  }
  return null;
}

function blockChance(defense, hasEvasion) {
  let chance = clamp(0.35 + defense * 0.005, 0.35, 0.7);
  if (hasEvasion) chance = clamp(chance + 0.25, 0.35, 0.9);
  return chance;
}

function applyTypeMultiplier(dmg, type, defenderRole) {
  const mult = (RESISTS[defenderRole] && RESISTS[defenderRole][type]) ?? 1.0;
  return Math.round(dmg * mult);
}

function getStatus(p, kind) {
  return p.statuses.find((s) => s.kind === kind && s.turns > 0);
}
function hasStatus(p, kind) {
  return !!getStatus(p, kind);
}

function addOrRefreshStatus(target, incoming) {
  if (!incoming) return;
  const existing = target.statuses.find((s) => s.kind === incoming.kind);
  if (existing) {
    existing.turns = Math.max(existing.turns, incoming.turns);
    Object.assign(existing, incoming);
  } else {
    target.statuses.push({ ...incoming });
  }
}

// --------------------
// Turn system
// --------------------
function computeTurnOrder(room) {
  const players = room.players.slice().filter((p) => p.hp > 0);

  if (room.mode === MODES.ONE_VS_ONE) {
    players.sort((a, b) => b.stats.speed - a.stats.speed);
    return players.map((p) => p.seat);
  }

  const teamA = room.players.filter((p) => p.team === TEAM_A).sort((a, b) => b.stats.speed - a.stats.speed);
  const teamB = room.players.filter((p) => p.team === TEAM_B).sort((a, b) => b.stats.speed - a.stats.speed);

  const order = [];
  const maxLen = Math.max(teamA.length, teamB.length);
  for (let i = 0; i < maxLen; i++) {
    if (teamA[i]) order.push(teamA[i].seat);
    if (teamB[i]) order.push(teamB[i].seat);
  }
  return order.length ? order : (SEAT_ORDER[room.mode] || SEAT_ORDER[DEFAULT_MODE]).slice();
}

function advanceTurnSeat(room) {
  const order = room.turnOrder || (SEAT_ORDER[room.mode] || SEAT_ORDER[DEFAULT_MODE]).slice();
  const aliveSeats = new Set(alivePlayers(room).map((p) => p.seat));
  if (aliveSeats.size === 0) return null;

  for (let i = 0; i < order.length; i++) {
    room.turnIndex = (room.turnIndex + 1) % order.length;
    const seat = order[room.turnIndex];
    if (aliveSeats.has(seat)) return seat;
  }
  return [...aliveSeats][0];
}

function checkWin(room) {
  const aAlive = alivePlayersOnTeam(room, TEAM_A).length;
  const bAlive = alivePlayersOnTeam(room, TEAM_B).length;

  if (aAlive > 0 && bAlive > 0) return false;

  room.over = true;
  room.winnerTeam = aAlive > 0 ? TEAM_A : TEAM_B;
  addLog(room, `Team ${room.winnerTeam === TEAM_A ? "A" : "B"} wins!`);
  clearTimeout(room.turnTimer);
  emitState(room);
  return true;
}

function tickStartOfTurn(room) {
  const actor = getPlayer(room, room.turnSeat);
  if (!actor || actor.hp <= 0) return;

  actor.guarding = false;
  actor.resting = false;

  let dotTotal = 0;
  for (const s of actor.statuses) {
    if ((s.kind === "bleed" || s.kind === "burn" || s.kind === "poison") && s.turns > 0) {
      dotTotal += s.dmg || 0;
      s.turns -= 1;
    }
  }

  for (const s of actor.statuses) {
    if (s.kind === "bleed" || s.kind === "burn" || s.kind === "poison") continue;
    if (s.kind === "stun") continue;
    if (s.turns > 0) s.turns -= 1;
  }

  actor.statuses = actor.statuses.filter((s) => s.turns > 0);

  if (dotTotal > 0) {
    actor.hp = clamp(actor.hp - dotTotal, 0, MAX_HP);
    addLog(room, `${actor.role} takes ${dotTotal} damage from ongoing effects.`);
  }

  if (actor.hp <= 0) {
    addLog(room, `${actor.role} is down!`);
    checkWin(room);
    return;
  }

  const stun = getStatus(actor, "stun");
  if (stun) {
    stun.turns -= 1;
    actor.statuses = actor.statuses.filter((s) => s.turns > 0);
    addLog(room, `${actor.role} is stunned and loses the turn!`);
    endTurn(room);
  }
}

function startTurn(room) {
  if (room.over) return;

  const actor = getPlayer(room, room.turnSeat);
  if (!actor || actor.hp <= 0) room.turnSeat = advanceTurnSeat(room);

  room.turnEndsAt = Date.now() + TURN_MS;
  clearTimeout(room.turnTimer);

  room.turnTimer = setTimeout(() => {
    if (room.over) return;
    const a = getPlayer(room, room.turnSeat);
    if (!a || a.hp <= 0) return endTurn(room);
    addLog(room, `${a.role} ran out of time — auto Block!`);
    resolveAction(room, a.id, { key: MOVES.BLOCK.key, auto: true });
  }, TURN_MS + 25);

  tickStartOfTurn(room);
  emitState(room);
}

function endTurn(room) {
  if (room.over) {
    clearTimeout(room.turnTimer);
    emitState(room);
    return;
  }
  const nextSeat = advanceTurnSeat(room);
  if (nextSeat == null) {
    room.over = true;
    room.winnerTeam = null;
    addLog(room, "Game over.");
    clearTimeout(room.turnTimer);
    emitState(room);
    return;
  }
  room.turnSeat = nextSeat;
  startTurn(room);
}

// --------------------
// Damage modifiers
// --------------------
function damageWithDefense(raw) { return raw; }

function applyIncomingDamageModifiers(dmg, target) {
  const vuln = getStatus(target, "vulnerable");
  if (vuln?.mult) dmg = Math.round(dmg * vuln.mult);

  const exposed = getStatus(target, "exposed");
  if (exposed?.mult) dmg = Math.round(dmg * exposed.mult);

  const shield = getStatus(target, "shield");
  if (shield?.reduce) dmg = Math.max(0, dmg - shield.reduce);

  return dmg;
}

function pickDefaultTarget(room, actor, preferTeam) {
  const list = preferTeam === "ally" ? aliveAllies(room, actor) : aliveEnemies(room, actor);
  return list.length ? list[0] : null;
}

function resolveAttack(room, actor, target, move) {
  if (!target || target.hp <= 0) return;

  let dmg = damageWithDefense(move.dmg);
  dmg = applyTypeMultiplier(dmg, move.type, target.role);

  if (target.resting) dmg = Math.round(dmg * 1.15);
  dmg = applyIncomingDamageModifiers(dmg, target);

  let blocked = false;
  const hasEvasion = hasStatus(target, "evasion");
  if (target.guarding && !target.resting) {
    const chance = blockChance(target.stats.defense, hasEvasion);
    blocked = Math.random() < chance;
    if (blocked) {
      const mult = move.pierce ? 0.75 : 0.5;
      dmg = Math.round(dmg * mult);
    }
  }

  target.hp = clamp(target.hp - dmg, 0, MAX_HP);

  const extra = [];
  if (blocked) extra.push("blocked!");
  if (target.resting) extra.push("hit a resting target!");

  addLog(room, `${actor.role} uses ${move.name} on ${target.role} for ${dmg} damage${extra.length ? " (" + extra.join(" ") + ")" : ""}.`);

  if (move.statusTarget) {
    addOrRefreshStatus(target, move.statusTarget);
  }

  target.guarding = false;
  target.resting = false;
}

// --------------------
// Action resolver
// --------------------
function resolveAction(room, socketId, action) {
  if (!room.started || room.over) return;

  const actor = room.players.find((p) => p.id === socketId);
  if (!actor) return;

  if (actor.seat !== room.turnSeat) {
    io.to(socketId).emit("action_error", "Not your turn.");
    return;
  }

  if (actor.hp <= 0) {
    io.to(socketId).emit("action_error", "You are down.");
    return endTurn(room);
  }

  const allowed = ROLE_MOVESETS[actor.role] || [MOVES.BLOCK, MOVES.REST];
  const move = allowed.find((m) => m.key === action.key);

  if (!move) return io.to(socketId).emit("action_error", "Invalid move.");

  const cost = move.stamina || 0;
  if (actor.stamina < cost) return io.to(socketId).emit("action_error", "Not enough stamina.");

  actor.stamina = clamp(actor.stamina - cost, 0, MAX_STAMINA);

  if (move.key === MOVES.BLOCK.key) {
    actor.guarding = true;
    actor.resting = false;
    addLog(room, `${actor.role} prepares to Block.`);
    return endTurn(room);
  }

  if (move.key === MOVES.REST.key) {
    actor.resting = true;
    actor.guarding = false;
    actor.stamina = clamp(actor.stamina + REST_GAIN, 0, MAX_STAMINA);
    addLog(room, `${actor.role} rests and recovers ${REST_GAIN} stamina (but is vulnerable).`);
    return endTurn(room);
  }

  // Heal
  if (move.heal) {
    let target = null;
    if (typeof action.targetSeat === "number") target = getPlayer(room, action.targetSeat);
    else target = pickDefaultTarget(room, actor, "ally");

    if (!target || target.hp <= 0 || target.team !== actor.team) {
      io.to(socketId).emit("action_error", "Choose a living ally to heal.");
      return;
    }

    const before = target.hp;
    target.hp = clamp(target.hp + move.heal, 0, MAX_HP);
    addLog(room, `${actor.role} uses ${move.name} on ${target.role}, healing ${target.hp - before} HP.`);
    return endTurn(room);
  }

  // Buff-only move (smoke bomb / protective gear)
  if (!move.dmg && (move.statusSelf || move.statusTarget)) {
    if (move.statusSelf) addOrRefreshStatus(actor, move.statusSelf);

    if (move.statusTarget) {
      let target = null;
      const wantAlly = move.targetTeam === "ally";
      if (typeof action.targetSeat === "number") target = getPlayer(room, action.targetSeat);
      else target = pickDefaultTarget(room, actor, wantAlly ? "ally" : "enemy");

      if (
        !target ||
        target.hp <= 0 ||
        (wantAlly && target.team !== actor.team) ||
        (!wantAlly && target.team === actor.team)
      ) {
        io.to(socketId).emit("action_error", wantAlly ? "Choose a living ally." : "Choose a living enemy.");
        return;
      }

      addOrRefreshStatus(target, move.statusTarget);
      addLog(room, `${actor.role} uses ${move.name} on ${target.role}.`);
    }

    return endTurn(room);
  }

  // AoE (cleave)
  if (move.aoe === "enemies") {
    const targets = aliveEnemies(room, actor);
    if (!targets.length) {
      addLog(room, `${actor.role} uses ${move.name}, but there are no enemies left.`);
      checkWin(room);
      return;
    }

    addLog(room, `${actor.role} uses ${move.name} hitting all enemies!`);
    for (const t of targets) resolveAttack(room, actor, t, move);

    if (move.statusSelf) addOrRefreshStatus(actor, move.statusSelf);

    if (checkWin(room)) return;
    return endTurn(room);
  }

  // Single target attack
  let target = null;
  if (typeof action.targetSeat === "number") target = getPlayer(room, action.targetSeat);
  if (!target) target = pickDefaultTarget(room, actor, "enemy");

  if (!target || target.hp <= 0 || target.team === actor.team) {
    io.to(socketId).emit("action_error", "Choose a living enemy target.");
    return;
  }

  resolveAttack(room, actor, target, move);
  if (move.statusSelf) addOrRefreshStatus(actor, move.statusSelf);

  if (checkWin(room)) return;
  endTurn(room);
}

// --------------------
// Rooms + queues
// --------------------
const rooms = new Map();
// queue stores objects: { id, role }
const queues = {
  [MODES.ONE_VS_ONE]: [],
  [MODES.TWO_VS_TWO]: [],
};

function publicRoomState(room) {
  return {
    code: room.code,
    mode: room.mode,
    started: room.started,
    over: room.over,
    winnerTeam: room.winnerTeam,
    turnSeat: room.turnSeat,
    turnEndsAt: room.turnEndsAt,
    log: room.log.slice(-12),
    players: room.players
      .slice()
      .sort((a, b) => a.seat - b.seat)
      .map((p) => ({
        id: p.id,
        seat: p.seat,
        team: p.team,
        role: p.role,
        hp: p.hp,
        stamina: p.stamina,
        guarding: p.guarding,
        resting: p.resting,
        statuses: p.statuses.map((s) => ({ ...s })),
        stats: { ...p.stats },
        alive: p.hp > 0,
      })),
  };
}

function emitState(room) {
  for (const p of room.players) {
    io.to(p.id).emit("state", { youSeat: p.seat, state: publicRoomState(room) });
  }
}

function maxPlayersForMode(mode) {
  return mode === MODES.ONE_VS_ONE ? 2 : 4;
}

function canStart(room) {
  const maxP = maxPlayersForMode(room.mode);
  if (room.players.length < maxP) return false;

  if (room.mode === MODES.TWO_VS_TWO) {
    if (alivePlayersOnTeam(room, TEAM_A).length < 2) return false;
    if (alivePlayersOnTeam(room, TEAM_B).length < 2) return false;
  }
  return true;
}

function startGame(room) {
  room.started = true;
  room.over = false;
  room.winnerTeam = null;

  room.turnOrder = computeTurnOrder(room);
  room.turnIndex = -1;
  room.turnSeat = advanceTurnSeat(room);

  addLog(room, `Match started (${room.mode})! Turn order: ${room.turnOrder.join(" → ")}.`);
  startTurn(room);
}

// --------------------
// Socket.IO
// --------------------
io.on("connection", (socket) => {
  socket.emit("hello", {
    id: socket.id,
    roles: Object.values(ROLES),
    modes: [MODES.ONE_VS_ONE, MODES.TWO_VS_TWO],
    defaultMode: DEFAULT_MODE,
  });

  socket.on("set_preferred_role", ({ role } = {}) => {
    const r = setPreferredRole(socket, role);
    socket.emit("preferred_role_set", { role: r });
  });

  socket.on("create_room", ({ role, mode } = {}) => {
    const chosenMode = safeMode(mode);
    const chosenRole = setPreferredRole(socket, role);

    let code;
    do { code = makeRoomCode(); } while (rooms.has(code));

    const room = {
      code,
      mode: chosenMode,
      players: [],
      started: false,
      over: false,
      winnerTeam: null,
      turnSeat: 0,
      turnEndsAt: null,
      turnTimer: null,
      turnOrder: [],
      turnIndex: -1,
      log: [],
    };

    rooms.set(code, room);
    socket.join(code);

    const seat = 0;
    room.players.push(mkPlayer(socket.id, chosenRole, seat, room.mode));

    socket.emit("room_created", { code, mode: room.mode, youSeat: seat, yourRole: chosenRole });
    emitState(room);
  });

  socket.on("join_room", ({ code, role } = {}) => {
    code = (code || "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return socket.emit("room_error", "Room not found.");
    if (room.started) return socket.emit("room_error", "Match already started.");

    const maxP = maxPlayersForMode(room.mode);
    if (room.players.length >= maxP) return socket.emit("room_error", `Room is full (${room.mode}).`);

    const seat = nextOpenSeat(room);
    if (seat == null) return socket.emit("room_error", "No seat available.");

    const chosenRole = setPreferredRole(socket, role);
    room.players.push(mkPlayer(socket.id, chosenRole, seat, room.mode));

    socket.join(code);
    socket.emit("room_joined", { code, mode: room.mode, youSeat: seat, yourRole: chosenRole });
    io.to(code).emit("player_joined", { seat, role: chosenRole, team: teamForSeat(room.mode, seat) });

    if (canStart(room)) startGame(room);
    else emitState(room);
  });

  function handleSelectRole({ code, role } = {}) {
    code = (code || "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return;
    if (room.started) return io.to(socket.id).emit("action_error", "Can't change character after start.");

    const chosenRole = setPreferredRole(socket, role);
    const p = room.players.find((pp) => pp.id === socket.id);
    if (!p) return;

    p.role = chosenRole;
    p.stats = { ...(BASE_STATS[chosenRole] || p.stats) };
    p.hp = MAX_HP;
    p.stamina = MAX_STAMINA;
    p.statuses = [];
    p.guarding = false;
    p.resting = false;

    addLog(room, `Seat ${p.seat} selected ${chosenRole}.`);
    emitState(room);
  }

  socket.on("select_role", handleSelectRole);
  socket.on("select_character", handleSelectRole);

  socket.on("start_game", ({ code } = {}) => {
    code = (code || "").toUpperCase().trim();
    const room = rooms.get(code);
    if (!room) return;
    if (room.started) return;
    if (!canStart(room)) return io.to(socket.id).emit("room_error", `Not enough players to start ${room.mode}.`);
    startGame(room);
  });

  socket.on("quick_match", ({ mode, role } = {}) => {
    const chosenMode = safeMode(mode);
    const chosenRole = setPreferredRole(socket, role);

    const q = queues[chosenMode];

    if (q.some((e) => e.id === socket.id)) return;
    q.push({ id: socket.id, role: chosenRole });

    const need = maxPlayersForMode(chosenMode);
    if (q.length < need) {
      socket.emit("queued", { needed: need, have: q.length, mode: chosenMode });
      return;
    }

    const entries = q.splice(0, need);

    let code;
    do { code = makeRoomCode(); } while (rooms.has(code));

    const room = {
      code,
      mode: chosenMode,
      players: [],
      started: false,
      over: false,
      winnerTeam: null,
      turnSeat: 0,
      turnEndsAt: null,
      turnTimer: null,
      turnOrder: [],
      turnIndex: -1,
      log: [],
    };
    rooms.set(code, room);

    const seats = SEAT_ORDER[chosenMode] || SEAT_ORDER[DEFAULT_MODE];

    for (let i = 0; i < entries.length; i++) {
      const { id, role: r } = entries[i];
      const seat = seats[i];
      const finalRole = safeRole(r);

      room.players.push(mkPlayer(id, finalRole, seat, room.mode));
      io.sockets.sockets.get(id)?.join(code);
      io.to(id).emit("room_joined", { code, mode: room.mode, youSeat: seat, yourRole: finalRole });
      io.to(code).emit("player_joined", { seat, role: finalRole, team: teamForSeat(room.mode, seat) });
    }

    if (canStart(room)) startGame(room);
    else emitState(room);
  });

  socket.on("action", ({ code, key, targetSeat } = {}) => {
    const room = rooms.get((code || "").toUpperCase().trim());
    if (!room) return;
    resolveAction(room, socket.id, { key, targetSeat });
  });

  socket.on("disconnect", () => {
    for (const m of Object.values(MODES)) {
      const q = queues[m];
      const idx = q.findIndex((e) => e.id === socket.id);
      if (idx >= 0) q.splice(idx, 1);
    }

    for (const [code, room] of rooms) {
      const idx = room.players.findIndex((p) => p.id === socket.id);
      if (idx < 0) continue;

      const leaving = room.players[idx];
      const leavingSeat = leaving.seat;

      addLog(room, `${leaving.role} (seat ${leavingSeat}) disconnected and is down.`);
      room.players = room.players.filter((p) => p.id !== socket.id);

      if (room.players.length === 0) {
        clearTimeout(room.turnTimer);
        rooms.delete(code);
        break;
      }

      if (room.started && !room.over) {
        checkWin(room);
        if (room.turnSeat === leavingSeat && !room.over) endTurn(room);
        else emitState(room);
      } else {
        emitState(room);
      }

      break;
    }
  });
});

server.listen(PORT, () => {
  console.log(`Server running on http://localhost:${PORT}`);
});
