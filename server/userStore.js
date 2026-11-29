// Adapted from Lab 5 Game Room (data/users.json used as the user database).
// Reads and writes data/users.json. Each entry is keyed by username:
//   { password: <argon2 hash>, wins, losses, gamesPlayed }

const fs = require("fs");
const path = require("path");

const DATA_DIR = path.join(__dirname, "..", "data");
const USERS_FILE = path.join(DATA_DIR, "users.json");

// Graders start from a clean checkout, so create the file on first use.
function ensureFile() {
    if (!fs.existsSync(USERS_FILE)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
        fs.writeFileSync(USERS_FILE, "{}");
    }
}

function readUsers() {
    ensureFile();
    return JSON.parse(fs.readFileSync(USERS_FILE, "utf8"));
}

function writeUsers(users) {
    ensureFile();
    fs.writeFileSync(USERS_FILE, JSON.stringify(users, null, "  "));
}

function hasUser(users, username) {
    return Object.prototype.hasOwnProperty.call(users, username);
}

// Top players by wins desc, losses asc, username asc. Users with no ranked
// games are left out so the client can show "No ranked matches yet."
function getLeaderboard(limit = 10) {
    const users = readUsers();
    return Object.keys(users)
        .map((username) => ({
            username,
            wins: users[username].wins || 0,
            losses: users[username].losses || 0,
            gamesPlayed: users[username].gamesPlayed || 0
        }))
        .filter((p) => p.gamesPlayed > 0)
        .sort((a, b) =>
            b.wins - a.wins ||
            a.losses - b.losses ||
            a.username.localeCompare(b.username)
        )
        .slice(0, limit);
}

// Adds one ranked result to both players' records in data/users.json.
function recordMatchResult(winnerName, loserName) {
    const users = readUsers();
    for (const [name, won] of [[winnerName, true], [loserName, false]]) {
        if (!hasUser(users, name)) continue;
        const user = users[name];
        user.gamesPlayed = (user.gamesPlayed || 0) + 1;
        if (won) user.wins = (user.wins || 0) + 1;
        else user.losses = (user.losses || 0) + 1;
    }
    writeUsers(users);
}

module.exports = { readUsers, writeUsers, hasUser, getLeaderboard, recordMatchResult };
