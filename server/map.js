// New module (no lab equivalent). Map data copied from the frontend's demo
// backend, public/js/mock.js (MAP, INITIAL_CHARS, INITIAL_DOCS, EXIT_POS).
// It must stay identical: the walls are painted into
// public/assets/background/mansion-study.webp and the renderer is fixed at 10x8.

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

module.exports = { COLS, ROWS, MAP, CHARACTER_SPAWNS, DOCUMENTS, EXIT };
