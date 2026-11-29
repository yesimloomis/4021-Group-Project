// Adapted from Lab 6 Rock, Paper, Scissors! (join with validation, start the
// game, handle disconnect). Lab 6 had a single global game (players /
// gameStarted); this replaces it with a matchmaking queue and one Socket.IO
// room per match, stored in a Map of matchId -> match, so several two-player
// matches can run at the same time. Sockets are tied to the Lab 5 session user.
//
// Rematch: the frontend has no rematch prompt; its "Play Again" button sends
// match:join. After a match that ended normally, both players get a 30 s
// rematch window. If both send match:join in that window they are paired with
// each other again (roles swapped). A player who joins while the other has not
// answered yet waits for them; when the window closes, or the other player
// disconnects, they fall back to normal matchmaking.

const crypto = require("crypto");
const { createMatch, getStartPayload } = require("./match");
const game = require("./game");

const REMATCH_WINDOW_MS = 30000;
const WAITING_MESSAGE = "Waiting for an opponent...";
const REMATCH_WAITING_MESSAGE = "Waiting for your last opponent to play again...";

const queue = [];             // [{ socket, username }] waiting players, oldest first
const matches = new Map();    // matchId -> match state
const userMatches = new Map(); // username -> matchId (one active match per user)
const rematchOffers = new Map(); // username -> { opponent, lastRole, expiresAt, timer }

function noop() {}

function fail(ack, code, message) {
    ack({ ok: false, code, message });
}

function logState(label) {
    console.log(
        `[lobby] ${label} - queue: [${queue.map((e) => e.username).join(", ")}], matches: ${matches.size}`
    );
}

function removeFromQueue(socket) {
    const index = queue.findIndex((e) => e.socket.id === socket.id);
    if (index === -1) return false;
    queue.splice(index, 1);
    return true;
}

// Re-read the session from the store so a logout in another tab is noticed.
function currentUsername(socket) {
    return new Promise((resolve) => {
        const session = socket.request.session;
        if (!session) {
            resolve(null);
            return;
        }
        session.reload((err) => {
            if (err || !session.user) resolve(null);
            else resolve(session.user.username);
        });
    });
}

// ---------- Rematch offers ----------

// The offer is valid only while it has not expired and both sides still point at each other.
function activeOffer(username) {
    const offer = rematchOffers.get(username);
    if (!offer || offer.expiresAt <= Date.now()) return null;
    const back = rematchOffers.get(offer.opponent);
    if (!back || back.opponent !== username) return null;
    return offer;
}

function clearRematch(username) {
    const offer = rematchOffers.get(username);
    if (!offer) return;
    clearTimeout(offer.timer);
    rematchOffers.delete(username);
    const back = rematchOffers.get(offer.opponent);
    if (back && back.opponent === username) rematchOffers.delete(offer.opponent);
}

// Called after a match ends. Forfeits get no rematch: the other player left.
function offerRematch(io, match) {
    if (!match.result || match.result.reason === "opponent_disconnected") return;
    const spyName = match.players.spy.username;
    const detName = match.players.detective.username;
    clearRematch(spyName);
    clearRematch(detName);

    const expiresAt = Date.now() + REMATCH_WINDOW_MS;
    const timer = setTimeout(() => endRematchWindow(io, spyName, detName), REMATCH_WINDOW_MS);
    rematchOffers.set(spyName, { opponent: detName, lastRole: "spy", expiresAt, timer });
    rematchOffers.set(detName, { opponent: spyName, lastRole: "detective", expiresAt, timer });
}

// The window closed (or one player left): anyone still waiting for the
// rematch joins normal matchmaking.
function endRematchWindow(io, ...usernames) {
    usernames.forEach(clearRematch);
    for (const entry of queue) {
        if (usernames.includes(entry.username)) {
            entry.socket.emit("match:waiting", { message: WAITING_MESSAGE });
        }
    }
    tryPair(io);
}

// ---------- Matches ----------

// roles: optional { spy, detective } queue entries; random when omitted.
function startMatch(io, a, b, roles) {
    const matchId = crypto.randomUUID();
    const [spy, detective] = roles
        ? [roles.spy, roles.detective]
        : Math.random() < 0.5 ? [a, b] : [b, a];

    const match = createMatch(matchId, {
        spy: { socketId: spy.socket.id, username: spy.username },
        detective: { socketId: detective.socket.id, username: detective.username }
    });
    matches.set(matchId, match);

    for (const [entry, role] of [[spy, "spy"], [detective, "detective"]]) {
        userMatches.set(entry.username, matchId);
        entry.socket.data.matchId = matchId;
        entry.socket.data.role = role;
        entry.socket.join(match.room);
        // Per-socket emit: the private state differs per role.
        entry.socket.emit("match:start", getStartPayload(match, role));
    }
    match.onEnd = (m) => cleanupMatch(io, m);
    game.start(io, match);
    logState(`match ${matchId} started (spy: ${spy.username}, detective: ${detective.username})`);
}

function takeFromQueue(entry) {
    const index = queue.indexOf(entry);
    if (index !== -1) queue.splice(index, 1);
}

function tryPair(io) {
    // Drop entries whose socket went away without a disconnect being processed yet.
    for (let i = queue.length - 1; i >= 0; i--) {
        if (!queue[i].socket.connected) queue.splice(i, 1);
    }

    // 1) Rematches: both players of a finished match are back in the queue.
    for (const entry of queue.slice()) {
        if (!queue.includes(entry)) continue; // already paired in this loop
        const offer = activeOffer(entry.username);
        if (!offer) continue;
        const partner = queue.find((e) => e.username === offer.opponent);
        if (!partner) continue;
        takeFromQueue(entry);
        takeFromQueue(partner);
        clearRematch(entry.username);
        // Swap roles so each player gets to try the other side.
        const roles = offer.lastRole === "spy"
            ? { spy: partner, detective: entry }
            : { spy: entry, detective: partner };
        startMatch(io, entry, partner, roles);
    }

    // 2) Everyone else, oldest first. Players still waiting for a rematch
    //    answer are skipped until their window closes.
    const free = queue.filter((e) => !activeOffer(e.username));
    while (free.length >= 2) {
        const a = free.shift();
        const b = free.shift();
        takeFromQueue(a);
        takeFromQueue(b);
        startMatch(io, a, b);
    }
}

function cleanupMatch(io, match) {
    for (const role of ["spy", "detective"]) {
        const player = match.players[role];
        userMatches.delete(player.username);
        const sock = io.sockets.sockets.get(player.socketId);
        if (sock) {
            sock.leave(match.room);
            delete sock.data.matchId;
            delete sock.data.role;
        }
    }
    matches.delete(match.id);
    offerRematch(io, match);
}

// Called when a player disconnects or sends match:leave during a match.
// The remaining player is the winner; the match is unranked (CLAUDE.md Decision 1).
function forfeit(io, socket) {
    const match = matches.get(socket.data.matchId);
    if (!match || match.status !== "playing") return;

    // An arrest already decided the match; finish with that result.
    if (game.resolvePendingEnd(io, match)) return;

    const leavingRole = socket.data.role;
    const winnerRole = leavingRole === "spy" ? "detective" : "spy";
    const leaver = match.players[leavingRole].username;

    const remaining = io.sockets.sockets.get(match.players[winnerRole].socketId);
    if (remaining) {
        remaining.emit("match:opponentDisconnected", {
            message: "Your opponent disconnected."
        });
    }
    // Only the remaining player gets match:end; endMatch stops the tick and
    // calls match.onEnd (cleanupMatch).
    game.endMatch(io, match, winnerRole, "opponent_disconnected", {
        leaderboardEligible: false,
        roles: [winnerRole],
        sendFinalState: false
    });
    logState(`match ${match.id} ended (${leaver} left)`);
}

function init(io, gameSession) {
    // Share the Lab 5 express-session with Socket.IO (Socket.IO >= 4.6).
    io.engine.use(gameSession);

    // Reject sockets with no signed-in user; the client shows this message.
    io.use((socket, next) => {
        const session = socket.request.session;
        if (!session || !session.user) {
            next(new Error("Please sign in first."));
            return;
        }
        socket.data.username = session.user.username;
        next();
    });

    io.on("connection", (socket) => {
        console.log(`[lobby] ${socket.data.username} connected (${socket.id})`);
        game.registerHandlers(io, socket, (matchId) => matches.get(matchId));

        socket.on("match:join", async (payload, ack) => {
            if (typeof ack !== "function") ack = typeof payload === "function" ? payload : noop;

            const username = await currentUsername(socket);
            if (!username || username !== socket.data.username) {
                fail(ack, "NOT_SIGNED_IN", "Please sign in first.");
                return;
            }
            if (socket.data.matchId || userMatches.has(username)) {
                fail(ack, "IN_MATCH", "You are already in a match.");
                return;
            }
            const existing = queue.find((e) => e.username === username);
            if (existing) {
                if (existing.socket.id === socket.id) {
                    ack({ ok: true }); // repeated join from the same socket
                } else {
                    fail(ack, "ALREADY_QUEUED", "You are already waiting for a match in another window.");
                }
                return;
            }

            queue.push({ socket, username });
            ack({ ok: true });
            logState(`${username} joined the queue`);

            tryPair(io);
            if (queue.some((e) => e.socket.id === socket.id)) {
                socket.emit("match:waiting", {
                    message: activeOffer(username) ? REMATCH_WAITING_MESSAGE : WAITING_MESSAGE
                });
            }
        });

        socket.on("match:leave", (payload, ack) => {
            if (typeof ack !== "function") ack = typeof payload === "function" ? payload : noop;

            if (removeFromQueue(socket)) {
                logState(`${socket.data.username} left the queue`);
            } else if (socket.data.matchId) {
                forfeit(io, socket);
            }
            ack({ ok: true });
        });

        socket.on("disconnect", () => {
            const username = socket.data.username;
            console.log(`[lobby] ${username} disconnected (${socket.id})`);
            if (removeFromQueue(socket)) {
                logState(`${username} removed from the queue`);
            } else if (socket.data.matchId) {
                forfeit(io, socket);
            }
            // A player who leaves the site cancels the rematch, so the other
            // player stops waiting for them.
            const offer = rematchOffers.get(username);
            if (offer) endRematchWindow(io, username, offer.opponent);
        });
    });
}

module.exports = { init, matches };
