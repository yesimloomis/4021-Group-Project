// New module (no lab equivalent); follows Lab 6's server-authoritative model:
// all movement is decided on the server and clients only render the result.
// NPC wandering: each character has its own brain that picks a destination,
// walks there one tile at a time along a shortest path, and pauses now and
// then. Every NPC steps on its own randomised timer (CLAUDE.md Decision 4) so
// the Detective cannot single out the Spy by a shared NPC rhythm.
// The same brain is reused to auto-move the Spy during Blend In.

const { COLS, ROWS, DOCUMENTS, isFloor } = require("./map");
const { isWalkable } = require("./match");

const DIRS = [
    { name: "up", dx: 0, dy: -1 },
    { name: "down", dx: 0, dy: 1 },
    { name: "left", dx: -1, dy: 0 },
    { name: "right", dx: 1, dy: 0 }
];

const STEP_MIN_MS = 300;          // time between steps while walking
const STEP_MAX_MS = 700;
const ARRIVE_PAUSE_MIN_MS = 800;  // idle time after reaching a destination
const ARRIVE_PAUSE_MAX_MS = 2500;
const RANDOM_PAUSE_CHANCE = 0.12; // chance of a short stop mid-walk
const RANDOM_PAUSE_MIN_MS = 600;
const RANDOM_PAUSE_MAX_MS = 1500;
const DOCUMENT_DESTINATION_CHANCE = 0.4; // NPCs also visit documents, so scans
                                         // do not point only at the Spy
const MAX_BLOCKED_STEPS = 3;      // give up on a destination after this many blocked steps

const FLOOR_TILES = [];
for (let y = 0; y < ROWS; y++) {
    for (let x = 0; x < COLS; x++) {
        if (isFloor(x, y)) FLOOR_TILES.push({ x, y });
    }
}

// Floor tiles on or next to a document.
const DOCUMENT_AREA_TILES = FLOOR_TILES.filter((t) =>
    DOCUMENTS.some((d) => Math.abs(t.x - d.position.x) + Math.abs(t.y - d.position.y) <= 1)
);

function randInt(min, max) {
    return min + Math.floor(Math.random() * (max - min + 1));
}

function pickRandom(list) {
    return list[Math.floor(Math.random() * list.length)];
}

function createBrain(now) {
    return {
        destination: null,
        blockedSteps: 0,
        // Random first step so NPCs do not all start moving on the same tick.
        nextStepAt: now + randInt(0, STEP_MAX_MS)
    };
}

// Fresh brain for the Spy when Blend In starts, so the auto-walk begins with
// a new destination and a normal NPC step delay instead of a stale pause.
function resetBrain(match, charId, now) {
    match.npcBrains[charId] = {
        destination: null,
        blockedSteps: 0,
        nextStepAt: now + randInt(100, STEP_MIN_MS)
    };
}

function pickDestination(char) {
    const pool = Math.random() < DOCUMENT_DESTINATION_CHANCE ? DOCUMENT_AREA_TILES : FLOOR_TILES;
    const candidates = pool.filter(
        (t) => Math.abs(t.x - char.position.x) + Math.abs(t.y - char.position.y) >= 2
    );
    return pickRandom(candidates.length > 0 ? candidates : FLOOR_TILES);
}

// First step of a shortest path from `from` to `to` around walls (BFS).
// Other characters are ignored here; they are handled as temporary blocks.
function firstStepToward(from, to) {
    const key = (x, y) => y * COLS + x;
    const firstDir = new Map([[key(from.x, from.y), null]]);
    const queue = [from];
    while (queue.length > 0) {
        const cur = queue.shift();
        if (cur.x === to.x && cur.y === to.y) return firstDir.get(key(cur.x, cur.y));
        for (const d of DIRS) {
            const nx = cur.x + d.dx;
            const ny = cur.y + d.dy;
            if (!isFloor(nx, ny) || firstDir.has(key(nx, ny))) continue;
            firstDir.set(key(nx, ny), firstDir.get(key(cur.x, cur.y)) || d);
            queue.push({ x: nx, y: ny });
        }
    }
    return null;
}

// Moves one character one tile if its timer is due. Returns true if it moved.
function stepCharacter(match, char, brain, now) {
    if (now < brain.nextStepAt) return false;
    brain.nextStepAt = now + randInt(STEP_MIN_MS, STEP_MAX_MS);

    if (!brain.destination) brain.destination = pickDestination(char);

    const atDestination =
        char.position.x === brain.destination.x && char.position.y === brain.destination.y;
    if (atDestination) {
        brain.destination = null;
        brain.blockedSteps = 0;
        brain.nextStepAt = now + randInt(ARRIVE_PAUSE_MIN_MS, ARRIVE_PAUSE_MAX_MS);
        return false;
    }

    if (Math.random() < RANDOM_PAUSE_CHANCE) {
        brain.nextStepAt = now + randInt(RANDOM_PAUSE_MIN_MS, RANDOM_PAUSE_MAX_MS);
        return false;
    }

    const dir = firstStepToward(char.position, brain.destination);
    if (!dir) {
        brain.destination = null;
        return false;
    }
    const nx = char.position.x + dir.dx;
    const ny = char.position.y + dir.dy;
    if (!isWalkable(match, nx, ny, char.id)) {
        // Someone is in the way: wait, and pick a new destination if it persists.
        brain.blockedSteps += 1;
        if (brain.blockedSteps >= MAX_BLOCKED_STEPS) {
            brain.destination = null;
            brain.blockedSteps = 0;
        }
        return false;
    }

    char.position.x = nx;
    char.position.y = ny;
    char.direction = dir.name;
    brain.blockedSteps = 0;
    return true;
}

// Advances every NPC. The Spy's character is moved only while Blend In is active.
function updateNpcs(match, now) {
    const blending = match.spy.blendRemainingMs > 0;
    for (const char of match.characters) {
        if (char.id === match.spyCharacterId && !blending) continue;
        if (!match.npcBrains[char.id]) match.npcBrains[char.id] = createBrain(now);
        stepCharacter(match, char, match.npcBrains[char.id], now);
    }
}

module.exports = { DIRS, createBrain, resetBrain, updateNpcs };
