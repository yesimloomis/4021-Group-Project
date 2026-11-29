// Adapted from Lab 6 Rock, Paper, Scissors! (server keeps hidden per-player
// state; players only see what they are allowed to see). Lab 6 had one global
// game; here each match is its own state object.
// Holds a match's state and builds the public / private views sent to clients.
// The game loop and player actions live in game.js.

const { MAP, CHARACTER_SPAWNS, DOCUMENTS, EXIT, isFloor } = require("./map");

const MATCH_DURATION_MS = 180000;
const SCANS_PER_MATCH = 2;
const ARRESTS_PER_MATCH = 2;

function clonePos(p) {
    return { x: p.x, y: p.y };
}

// players: { spy: { socketId, username }, detective: { socketId, username } }
function createMatch(matchId, players) {
    const spyIndex = Math.floor(Math.random() * CHARACTER_SPAWNS.length);
    const now = Date.now();
    const positionHistory = {};
    CHARACTER_SPAWNS.forEach((c) => {
        positionHistory[c.id] = [{ x: c.position.x, y: c.position.y, t: now }];
    });

    return {
        id: matchId,
        room: `match:${matchId}`,
        status: "playing",
        startTime: now,
        durationMs: MATCH_DURATION_MS,
        players,
        spyCharacterId: CHARACTER_SPAWNS[spyIndex].id, // never sent to the Detective
        characters: CHARACTER_SPAWNS.map((c) => ({
            id: c.id,
            position: clonePos(c.position),
            direction: c.direction
        })),
        documents: DOCUMENTS.map((d) => ({
            id: d.id,
            position: clonePos(d.position),
            collected: false
        })),
        exit: { position: clonePos(EXIT.position) },
        spy: {
            cheatEnabled: false,
            cheatUsedEver: false,
            blendRemainingMs: 0,
            blendCooldownMs: 0,
            lastMoveAt: 0
        },
        detective: {
            cheatEnabled: false,
            cheatUsedEver: false,
            scansRemaining: SCANS_PER_MATCH,
            arrestsRemaining: ARRESTS_PER_MATCH
        },
        // Updated as things happen. The first five fields are the ones the
        // results screen shows (public/js/app.js handleMatchEnd); the last two
        // are extra detail sent in match:end that the client ignores.
        stats: {
            documentsCollected: 0,
            scansUsed: 0,
            correctArrests: 0,
            incorrectArrests: 0,
            blendUses: 0,
            documentTimeline: [], // [{ documentId, atMs }] ms since match start
            abilityUses: { blend: 0, scan: 0, arrest: 0, cheatToggle: 0 }
        },
        positionHistory, // charId -> [{ x, y, t }] recent positions (used by scans)
        npcBrains: {},   // charId -> wandering state (npc.js)
        timer: null,     // tick interval (game.js)
        pendingEnd: null, // { winner, reason, timer } while an arrest result is shown
        result: null,     // { winner, reason } once the match has ended
        onEnd: null      // cleanup callback set by lobby.js
    };
}

function remainingMs(match) {
    return Math.max(0, match.durationMs - (Date.now() - match.startTime));
}

function getCharacter(match, id) {
    return match.characters.find((c) => c.id === id) || null;
}

function getSpyCharacter(match) {
    return getCharacter(match, match.spyCharacterId);
}

function isExitUnlocked(match) {
    return match.documents.every((d) => d.collected);
}

// In bounds, not a wall, and not occupied by another character.
// Documents and the exit do not block movement.
function isWalkable(match, x, y, ignoreCharId) {
    if (!isFloor(x, y)) return false;
    return !match.characters.some(
        (c) => c.id !== ignoreCharId && c.position.x === x && c.position.y === y
    );
}

// A match counts for the leaderboard only if neither player ever used cheat mode.
function isLeaderboardEligible(match) {
    return !match.spy.cheatUsedEver && !match.detective.cheatUsedEver;
}

// Identical for both players. Must never contain the Spy's identity.
function getPublicState(match) {
    return {
        matchId: match.id,
        status: match.status,
        serverTime: Date.now(),
        remainingMs: remainingMs(match),
        characters: match.characters.map((c) => ({
            id: c.id,
            position: clonePos(c.position),
            direction: c.direction
        })),
        documents: match.documents.map((d) => ({
            id: d.id,
            position: clonePos(d.position),
            collected: d.collected
        })),
        exit: {
            position: clonePos(match.exit.position),
            unlocked: isExitUnlocked(match)
        }
    };
}

function getPrivateState(match, role) {
    if (role === "spy") {
        return {
            role: "spy",
            controlledCharacterId: match.spyCharacterId,
            blendRemainingMs: match.spy.blendRemainingMs,
            blendCooldownMs: match.spy.blendCooldownMs,
            cheatEnabled: match.spy.cheatEnabled
        };
    }
    const state = {
        role: "detective",
        scansRemaining: match.detective.scansRemaining,
        arrestsRemaining: match.detective.arrestsRemaining,
        cheatEnabled: match.detective.cheatEnabled
    };
    // The Spy is revealed to the Detective only in cheat mode.
    if (match.detective.cheatEnabled) {
        state.revealedSpyCharacterId = match.spyCharacterId;
    }
    return state;
}

function getStartPayload(match, role) {
    return {
        matchId: match.id,
        map: MAP.map((row) => row.slice()),
        publicState: getPublicState(match),
        privateState: getPrivateState(match, role)
    };
}

// Payload for match:end (same for both players).
function getEndPayload(match, winner, reason, leaderboardEligible) {
    return {
        winner,
        reason,
        durationMs: Date.now() - match.startTime,
        statistics: {
            ...match.stats,
            documentTimeline: match.stats.documentTimeline.map((e) => ({ ...e })),
            abilityUses: { ...match.stats.abilityUses }
        },
        leaderboardEligible
    };
}

module.exports = {
    createMatch,
    remainingMs,
    getCharacter,
    getSpyCharacter,
    isExitUnlocked,
    isWalkable,
    isLeaderboardEligible,
    getPublicState,
    getPrivateState,
    getStartPayload,
    getEndPayload
};
