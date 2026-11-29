// Adapted from Lab 6 Rock, Paper, Scissors! (the server holds the whole game
// state, clients only send actions, hidden choices are never broadcast, and
// the server decides when the game ends and tells each player the result).
// Lab 6 ended a round when every player had chosen; here a fixed-rate tick
// loop runs per match until a win condition is met.
//
// Privacy: the client expects one game:state event carrying both
// { publicState, privateState } (public/js/app.js handleGameState), so it is
// emitted per socket rather than broadcast to the room. publicState is
// identical for both players and never names the Spy; the Spy's identity is
// only in the Spy's privateState (and the Detective's, only while the
// Detective's cheat mode is on).

const {
    remainingMs,
    getCharacter,
    getSpyCharacter,
    isExitUnlocked,
    isWalkable,
    isLeaderboardEligible,
    getPublicState,
    getPrivateState,
    getEndPayload
} = require("./match");
const { DIRS, resetBrain, updateNpcs } = require("./npc");
const { recordMatchResult } = require("./userStore");

const TICK_MS = 100;               // 10 Hz simulation
const BROADCAST_EVERY_TICKS = 2;   // game:state to both players every 200 ms (Decision 4)
const SPY_MOVE_GAP_MS = 300;       // matches the client throttle (controls.js)
const SPY_MOVE_GAP_CHEAT_MS = 150;
const MOVE_GAP_TOLERANCE_MS = 20;  // network jitter allowance, as in mock.js
const BLEND_DURATION_MS = 3000;
const BLEND_COOLDOWN_MS = 15000;   // counted from activation (Decision 5)
const SCAN_RADIUS = 2;             // Manhattan distance that counts as "near" a document
const SCAN_WINDOW_MS = 5000;       // how far back a scan looks
const SCAN_EFFECT_MS = 1800;
const ARREST_RESULT_DELAY_MS = 600; // let the arrest animation play before match:end
const ROLES = ["spy", "detective"];

function noop() {}

function fail(ack, code, message) {
    ack({ ok: false, code, message });
}

function manhattan(a, b) {
    return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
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

// ---------- Position history (for scans) ----------

// Appends a character's position when it changes and drops entries that ended
// before the scan window. The newest entry older than the window is kept,
// because the character was still standing there when the window began.
function recordPositions(match, now) {
    for (const c of match.characters) {
        const history = match.positionHistory[c.id];
        const last = history[history.length - 1];
        if (last.x !== c.position.x || last.y !== c.position.y) {
            history.push({ x: c.position.x, y: c.position.y, t: now });
        }
        while (history.length > 1 && history[1].t <= now - SCAN_WINDOW_MS) history.shift();
    }
}

// Characters that were within SCAN_RADIUS of the document during the last SCAN_WINDOW_MS.
function charactersRecentlyNear(match, doc, now) {
    recordPositions(match, now);
    return match.characters
        .filter((c) => match.positionHistory[c.id].some((p) => manhattan(p, doc.position) <= SCAN_RADIUS))
        .map((c) => c.id);
}

// ---------- Match end ----------

// Ends the match if the Spy stands on the open exit. Returns true if it ended.
function checkEscape(io, match) {
    const spy = getSpyCharacter(match);
    if (isExitUnlocked(match) && manhattan(spy.position, match.exit.position) === 0) {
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
    if (match.pendingEnd) {
        clearTimeout(match.pendingEnd.timer);
        match.pendingEnd = null;
    }

    const roles = options.roles || ROLES;
    let eligible =
        options.leaderboardEligible !== undefined ? options.leaderboardEligible : isLeaderboardEligible(match);

    // Update the leaderboard before match:end, because the results screen
    // fetches GET /api/leaderboard as soon as it receives match:end.
    if (eligible) {
        const loser = winner === "spy" ? "detective" : "spy";
        try {
            recordMatchResult(match.players[winner].username, match.players[loser].username);
        } catch (err) {
            console.error("[game] could not save the match result:", err);
            eligible = false; // do not tell players the leaderboard was updated
        }
    }
    match.result = { winner, reason };

    if (options.sendFinalState !== false) sendState(io, match, roles);
    const payload = getEndPayload(match, winner, reason, eligible);
    for (const role of roles) {
        const sock = socketFor(io, match, role);
        if (sock) sock.emit("match:end", payload);
    }
    console.log(`[game] match ${match.id} ended: ${winner} wins (${reason})`, JSON.stringify(payload.statistics));

    if (match.onEnd) match.onEnd(match);
}

// A decisive arrest freezes the match (no movement, no actions, no timer) and
// ends it after the arrest effect has had time to play, as in mock.js.
function scheduleEnd(io, match, winner, reason) {
    const timer = setTimeout(() => {
        match.pendingEnd = null;
        endMatch(io, match, winner, reason);
    }, ARREST_RESULT_DELAY_MS);
    match.pendingEnd = { winner, reason, timer };
}

// Used by lobby.js when a player leaves while an arrest result is pending:
// the arrest already decided the match, so it ends with that result now.
function resolvePendingEnd(io, match) {
    if (!match.pendingEnd) return false;
    const { winner, reason } = match.pendingEnd;
    endMatch(io, match, winner, reason);
    return true;
}

// ---------- Tick loop ----------

function tick(io, match) {
    if (match.status !== "playing" || match.pendingEnd) return;
    const now = Date.now();
    const dt = now - match.lastTickAt;
    match.lastTickAt = now;

    match.spy.blendRemainingMs = Math.max(0, match.spy.blendRemainingMs - dt);
    match.spy.blendCooldownMs = Math.max(0, match.spy.blendCooldownMs - dt);

    // Also auto-moves the Spy while Blend In is active.
    updateNpcs(match, now);
    recordPositions(match, now);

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
    match.lastTickAt = Date.now();
    match.tickCount = 0;
    match.timer = setInterval(() => tick(io, match), TICK_MS);
}

// ---------- Spy actions ----------

function handleSpyMove(io, match, payload, ack) {
    const spyState = match.spy;
    // Manual input is ignored while the server is auto-moving the Spy.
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
    recordPositions(match, now);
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
    if (!cheat && manhattan(spy.position, doc.position) > 1) {
        fail(ack, "TOO_FAR", "Move next to a document to collect it.");
        return;
    }

    doc.collected = true;
    match.stats.documentsCollected += 1;
    match.stats.documentTimeline.push({ documentId: doc.id, atMs: Date.now() - match.startTime });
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

function handleSpyBlend(io, match, payload, ack) {
    const spyState = match.spy;
    if (spyState.blendRemainingMs > 0) {
        fail(ack, "ACTIVE", "Blend In is already active.");
        return;
    }
    if (!spyState.cheatEnabled && spyState.blendCooldownMs > 0) {
        fail(ack, "COOLDOWN", "Blend In is on cooldown.");
        return;
    }

    spyState.blendRemainingMs = BLEND_DURATION_MS;
    spyState.blendCooldownMs = spyState.cheatEnabled ? 0 : BLEND_COOLDOWN_MS;
    resetBrain(match, match.spyCharacterId, Date.now());
    match.stats.blendUses += 1;
    match.stats.abilityUses.blend += 1;
    ack({ ok: true });

    // Only the Spy learns that Blend In started.
    sendState(io, match, ["spy"]);
}

// ---------- Detective actions ----------

function handleDetectiveScan(io, match, payload, ack) {
    const det = match.detective;
    if (det.scansRemaining <= 0) {
        fail(ack, "NO_SCANS", "No scans remaining.");
        return;
    }
    const doc = match.documents.find((d) => d.id === (payload && payload.documentId));
    if (!doc) {
        fail(ack, "INVALID_DOC", "Select a valid document zone.");
        return;
    }

    det.scansRemaining -= 1;
    match.stats.scansUsed += 1;
    match.stats.abilityUses.scan += 1;
    const affectedCharacterIds = charactersRecentlyNear(match, doc, Date.now());
    ack({ ok: true });

    // Scan results go only to the Detective (Decision 3).
    sendEffect(io, match, {
        type: "scan",
        documentId: doc.id,
        position: { x: doc.position.x, y: doc.position.y },
        affectedCharacterIds,
        durationMs: SCAN_EFFECT_MS
    }, ["detective"]);
    sendState(io, match, ["detective"]);
}

function handleDetectiveArrest(io, match, payload, ack) {
    const det = match.detective;
    if (!det.cheatEnabled && det.arrestsRemaining <= 0) {
        fail(ack, "NO_ARRESTS", "No arrest attempts remaining.");
        return;
    }
    const target = getCharacter(match, payload && payload.characterId);
    if (!target) {
        fail(ack, "INVALID_CHAR", "Select a suspect first.");
        return;
    }

    const correct = target.id === match.spyCharacterId;
    // Cheat mode gives unlimited arrests: the counter is not used up.
    if (!det.cheatEnabled) det.arrestsRemaining -= 1;
    if (correct) match.stats.correctArrests += 1;
    else match.stats.incorrectArrests += 1;
    match.stats.abilityUses.arrest += 1;
    ack({ ok: true });

    // Both players see the arrest and whether it was correct (Decision 3).
    sendEffect(io, match, { type: "arrest", characterId: target.id, correct });
    sendState(io, match, ["detective"]);

    if (correct) {
        scheduleEnd(io, match, "detective", "spy_arrested");
    } else if (!det.cheatEnabled && det.arrestsRemaining <= 0) {
        scheduleEnd(io, match, "spy", "incorrect_arrests");
    }
}

// ---------- Both roles ----------

function handleCheatToggle(io, match, payload, ack, role) {
    const state = match[role];
    state.cheatEnabled = Boolean(payload && payload.enabled);
    match.stats.abilityUses.cheatToggle += 1;
    if (state.cheatEnabled) {
        state.cheatUsedEver = true; // the match is now unranked
        if (role === "spy") state.blendCooldownMs = 0;
    }
    ack({ ok: true });

    // Only the toggling player is told; for the Detective this state now
    // includes revealedSpyCharacterId (see getPrivateState).
    sendState(io, match, [role]);
}

// ---------- Socket wiring ----------

// Wraps an action handler with the checks every game event needs.
// allowedRole: "spy", "detective", or null for either.
function guarded(io, socket, getMatch, allowedRole, handler) {
    return (payload, ack) => {
        if (typeof ack !== "function") ack = typeof payload === "function" ? payload : noop;
        if (!socket.data.username) {
            fail(ack, "NOT_SIGNED_IN", "Please sign in first.");
            return;
        }
        const match = socket.data.matchId ? getMatch(socket.data.matchId) : null;
        if (!match || match.status !== "playing" || match.pendingEnd) {
            fail(ack, "MATCH_ENDED", "Match has already ended.");
            return;
        }
        const role = socket.data.role;
        if (allowedRole && role !== allowedRole) {
            fail(ack, "INVALID_ACTION", "Action not allowed.");
            return;
        }
        handler(io, match, payload, ack, role);
    };
}

function registerHandlers(io, socket, getMatch) {
    socket.on("spy:move", guarded(io, socket, getMatch, "spy", handleSpyMove));
    socket.on("spy:collect", guarded(io, socket, getMatch, "spy", handleSpyCollect));
    socket.on("spy:blend", guarded(io, socket, getMatch, "spy", handleSpyBlend));
    socket.on("detective:scan", guarded(io, socket, getMatch, "detective", handleDetectiveScan));
    socket.on("detective:arrest", guarded(io, socket, getMatch, "detective", handleDetectiveArrest));
    socket.on("cheat:toggle", guarded(io, socket, getMatch, null, handleCheatToggle));
}

module.exports = { start, endMatch, resolvePendingEnd, registerHandlers };
