// New module (no lab equivalent). Map data copied from the frontend's demo
// backend, public/js/mock.js (MAP, INITIAL_CHARS, INITIAL_DOCS, EXIT_POS).
// It must stay identical: the walls are painted into
// public/assets/background/mansion-study.webp and the renderer is fixed at 10x8.

const fs = require("fs");
const path = require("path");
const vm = require("vm");

const COLS = 10;
const ROWS = 8;

// map[y][x]: 1 = wall, 0 = floor
const MAP = [
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 0, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 1, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 0, 1, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
];

// Ids must stay "char_1".."char_8" (sprite file is picked from the number).
const CHARACTER_SPAWNS = [
    { id: "char_1", position: { x: 1, y: 1 }, direction: "right" },
    { id: "char_2", position: { x: 3, y: 2 }, direction: "down" },
    { id: "char_3", position: { x: 5, y: 3 }, direction: "left" },
    { id: "char_4", position: { x: 8, y: 1 }, direction: "down" },
    { id: "char_5", position: { x: 2, y: 5 }, direction: "right" },
    { id: "char_6", position: { x: 8, y: 4 }, direction: "left" },
    { id: "char_7", position: { x: 6, y: 6 }, direction: "up" },
    { id: "char_8", position: { x: 1, y: 7 }, direction: "right" }
];

// Ids must stay "doc_1".."doc_3" (hard-coded in index.html zone buttons).
const DOCUMENTS = [
    { id: "doc_1", position: { x: 4, y: 1 } },
    { id: "doc_2", position: { x: 7, y: 5 } },
    { id: "doc_3", position: { x: 3, y: 6 } }
];

const EXIT = { position: { x: 9, y: 7 } };

function isFloor(x, y) {
    return x >= 0 && x < COLS && y >= 0 && y < ROWS && MAP[y][x] === 0;
}

// Startup check that the grid above is still the one the frontend uses.
// public/js/mock.js is plain browser code that only assigns window.MockBackend
// when loaded, so it can be evaluated in a sandbox without changing public/.
function verifyAgainstFrontend() {
    try {
        const source = fs.readFileSync(
            path.join(__dirname, "..", "public", "js", "mock.js"), "utf8");
        const sandbox = { window: {} };
        vm.runInNewContext(source, sandbox, { timeout: 1000 });
        const frontendMap = sandbox.window.MockBackend && sandbox.window.MockBackend.MAP;
        if (JSON.stringify(frontendMap) !== JSON.stringify(MAP)) {
            console.warn("[map] WARNING: server/map.js MAP differs from public/js/mock.js MAP.");
        }
    } catch (err) {
        console.warn("[map] Could not verify the map against public/js/mock.js:", err.message);
    }
}
verifyAgainstFrontend();

module.exports = { COLS, ROWS, MAP, CHARACTER_SPAWNS, DOCUMENTS, EXIT, isFloor };
