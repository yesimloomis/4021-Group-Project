// Adapted from Lab 6 Rock, Paper, Scissors! (the server holds the whole game
// state, clients only send actions, and the server decides when the game ends
// and tells each player the result). Lab 6 ended a round when every player had
// chosen; here a fixed-rate tick loop runs per match until a win condition is met.
//
// Privacy: game:state carries { publicState, privateState } (docs/protocol.md),
// so it is emitted per socket. publicState is identical for both players and
// never names the Spy; the Spy's identity is only in the Spy's privateState
// (and the Detective's, only while the Detective's cheat mode is on).

const {
    remainingMs,
    getSpyCharacter,
    isExitUnlocked,
    isWalkable,
    isLeaderboardEligible,
    getPublicState,
    getPrivateState,
    getEndPayload
} = require("./match");
const { DIRS, updateNpcs } = require("./npc");

const TICK_MS = 100;            // 10 Hz simulation
const BROADCAST_EVERY_TICKS = 2; // game:state to both players every 200 ms (Decision 4)
const SCAN_RADIUS = 2;          // Manhattan distance that counts as "near" a document
const SPY_MOVE_GAP_MS = 300;    // matches the client throttle (controls.js)
const SPY_MOVE_GAP_CHEAT_MS = 150;
const MOVE_GAP_TOLERANCE_MS = 20; // network jitter allowance, as in mock.js
const ROLES = ["spy", "detective"];

function noop() {}

function fail(ack, code, message) {
    ack({ ok: false, code, message });
}

function socketFor(io, match, role) {
    return io.sockets.sockets.get(match.players[role].socketId) || null;
}

// Sends game:state to the given roles. publicState is built once and shared.
function sendState(io, match, roles = ROLES) {
    const publicState = getPublicState(match);
    for (const role of roles) {
        const sock = socketFor(io, match, role);
        if (sock) sock.emit("game:state", { publicState, privateState: getPrivateState(match, role) });
    }
}

function sendEffect(io, match, effect, roles = ROLES) {
    for (const role of roles) {
        const sock = socketFor(io, match, role);
        if (sock) sock.emit("game:effect", effect);
    }
}

// Remembers which characters were near each document and when (used by scans).
function recordVisits(match, now) {
    for (const doc of match.documents) {
        for (const c of match.characters) {
            const dist = Math.abs(c.position.x - doc.position.x) + Math.abs(c.position.y - doc.position.y);
            if (dist <= SCAN_RADIUS) match.recentVisits[doc.id][c.id] = now;
        }
    }
}

// Ends the match if the Spy stands on the open exit. Returns true if it ended.
function checkEscape(io, match) {
    const spy = getSpyCharacter(match);
    if (
        isExitUnlocked(match) &&
        spy.position.x === match.exit.position.x &&
        spy.position.y === match.exit.position.y
    ) {
        endMatch(io, match, "spy", "spy_escaped");
        return true;
    }
    return false;
}

// options:
//   leaderboardEligible - overrides the cheat-based default
//   roles               - who receives match:end (default: both players)
//   sendFinalState      - send one last game:state first (default: true)
function endMatch(io, match, winner, reason, options = {}) {
    if (match.status !== "playing") return;
    match.status = "ended";
    clearInterval(match.timer);
    match.timer = null;

    const roles = options.roles || ROLES;
    const eligible =
        options.leaderboardEligible !== undefined ? options.leaderboardEligible : isLeaderboardEligible(match);

    if (options.sendFinalState !== false) sendState(io, match, roles);
    const payload = getEndPayload(match, winner, reason, eligible);
    for (const role of roles) {
        const sock = socketFor(io, match, role);
        if (sock) sock.emit("match:end", payload);
    }
    console.log(`[game] match ${match.id} ended: ${winner} wins (${reason})`);

    if (match.onEnd) match.onEnd(match);
}

function tick(io, match) {
    if (match.status !== "playing") return;
    const now = Date.now();
    const dt = now - match.lastTickAt;
    match.lastTickAt = now;

    match.spy.blendRemainingMs = Math.max(0, match.spy.blendRemainingMs - dt);
    match.spy.blendCooldownMs = Math.max(0, match.spy.blendCooldownMs - dt);

    updateNpcs(match, now);
    recordVisits(match, now);

    // Covers the Spy being auto-moved onto the exit during Blend In.
    if (checkEscape(io, match)) return;

    if (remainingMs(match) <= 0) {
        endMatch(io, match, "detective", "time_expired");
        return;
    }

    match.tickCount += 1;
    if (match.tickCount % BROADCAST_EVERY_TICKS === 0) sendState(io, match);
}

function start(io, match) {
    const now = Date.now();
    match.lastTickAt = now;
    match.tickCount = 0;
    recordVisits(match, now);
    match.timer = setInterval(() => tick(io, match), TICK_MS);
}

// ---------- Player actions ----------

function handleSpyMove(io, match, payload, ack) {
    const spyState = match.spy;
    if (spyState.blendRemainingMs > 0) {
        fail(ack, "BLENDING", "Blend In is active.");
        return;
    }
    const now = Date.now();
    const minGap = spyState.cheatEnabled ? SPY_MOVE_GAP_CHEAT_MS : SPY_MOVE_GAP_MS;
    if (now - spyState.lastMoveAt < minGap - MOVE_GAP_TOLERANCE_MS) {
        fail(ack, "THROTTLED", "Moving too fast.");
        return;
    }
    const dir = DIRS.find((d) => d.name === (payload && payload.direction));
    if (!dir) {
        fail(ack, "INVALID_DIRECTION", "Invalid direction.");
        return;
    }
    const spy = getSpyCharacter(match);
    const nx = spy.position.x + dir.dx;
    const ny = spy.position.y + dir.dy;
    if (!isWalkable(match, nx, ny, spy.id)) {
        fail(ack, "BLOCKED", "Tile is blocked.");
        return;
    }

    spy.position.x = nx;
    spy.position.y = ny;
    spy.direction = dir.name;
    spyState.lastMoveAt = now;
    recordVisits(match, now);
    ack({ ok: true });

    if (checkEscape(io, match)) return;
    // Immediate feedback for the Spy only; the Detective sees it on the next tick.
    sendState(io, match, ["spy"]);
}

function handleSpyCollect(io, match, payload, ack) {
    const spy = getSpyCharacter(match);
    const cheat = match.spy.cheatEnabled;
    const requestedId = payload && payload.documentId;

    let doc = match.documents.find((d) => d.id === requestedId && !d.collected);
    // In cheat mode any uncollected document can be taken (Decision 2).
    if (!doc && cheat) doc = match.documents.find((d) => !d.collected);
    if (!doc) {
        fail(ack, "NO_DOCUMENT", "No uncollected document found.");
        return;
    }
    const dist = Math.abs(spy.position.x - doc.position.x) + Math.abs(spy.position.y - doc.position.y);
    if (!cheat && dist > 1) {
        fail(ack, "TOO_FAR", "Move next to a document to collect it.");
        return;
    }

    doc.collected = true;
    match.stats.documentsCollected += 1;
    ack({ ok: true });

    // Both players see the collection effect (Decision 3); it does not reveal who collected it.
    sendEffect(io, match, {
        type: "document_collected",
        documentId: doc.id,
        position: { x: doc.position.x, y: doc.position.y }
    });
    if (checkEscape(io, match)) return;
    sendState(io, match, ["spy"]);
}

// Wraps an action handler with the checks every game event needs.
function guarded(io, socket, getMatch, role, handler) {
    return (payload, ack) => {
        if (typeof ack !== "function") ack = typeof payload === "function" ? payload : noop;
        if (!socket.data.username) {
            fail(ack, "NOT_SIGNED_IN", "Please sign in first.");
            return;
        }
        const match = socket.data.matchId ? getMatch(socket.data.matchId) : null;
        if (!match || match.status !== "playing") {
            fail(ack, "MATCH_ENDED", "You are not in an active match.");
            return;
        }
        if (socket.data.role !== role) {
            fail(ack, "INVALID_ACTION", "Action not allowed.");
            return;
        }
        handler(io, match, payload, ack);
    };
}

function registerHandlers(io, socket, getMatch) {
    socket.on("spy:move", guarded(io, socket, getMatch, "spy", handleSpyMove));
    socket.on("spy:collect", guarded(io, socket, getMatch, "spy", handleSpyCollect));
}

module.exports = { start, endMatch, registerHandlers };
