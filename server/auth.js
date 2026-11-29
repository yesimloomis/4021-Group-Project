// Adapted from Lab 5 Game Room (register / signin / validate / signout with
// express-session and argon2). Changed to match what public/js/app.js expects:
// /api/* paths, errors as a 4xx status with { message } (the client shows
// data.message when res.ok is false), register also signs the user in, and
// only { username, password } is sent.

const express = require("express");
const argon2 = require("argon2");
const { readUsers, writeUsers, hasUser, getLeaderboard } = require("./userStore");

const router = express.Router();

// Reserved object keys must never become usernames (users.json is a plain object).
const RESERVED_NAMES = new Set(["__proto__", "constructor", "prototype"]);

function validateCredentials(username, password) {
    if (typeof username !== "string" || typeof password !== "string") {
        return "Username and password are required.";
    }
    if (username.length < 3) {
        return "Username must be at least 3 characters.";
    }
    if (!/^\w+$/.test(username)) {
        return "Username can only contain underscores, letters or numbers.";
    }
    if (RESERVED_NAMES.has(username)) {
        return "Username is not allowed.";
    }
    if (password.length < 6) {
        return "Password must be at least 6 characters.";
    }
    return null;
}

function signIn(req, username) {
    req.session.user = { username };
    return req.session.user;
}

router.post("/register", async (req, res) => {
    const body = req.body || {};
    const username = typeof body.username === "string" ? body.username.trim() : body.username;
    const password = body.password;

    const error = validateCredentials(username, password);
    if (error) {
        res.status(400).json({ message: error });
        return;
    }
    if (hasUser(readUsers(), username)) {
        res.status(409).json({ message: "Username has already been used." });
        return;
    }

    const hash = await argon2.hash(password);

    // Re-read after the async hash so a concurrent registration is not overwritten.
    const users = readUsers();
    if (hasUser(users, username)) {
        res.status(409).json({ message: "Username has already been used." });
        return;
    }
    users[username] = { password: hash, wins: 0, losses: 0, gamesPlayed: 0 };
    writeUsers(users);

    res.status(201).json({ user: signIn(req, username) });
});

router.post("/login", async (req, res) => {
    const body = req.body || {};
    const username = typeof body.username === "string" ? body.username.trim() : "";
    const password = typeof body.password === "string" ? body.password : "";

    const users = readUsers();
    // Same message for unknown user and wrong password.
    const invalid = () => res.status(401).json({ message: "Incorrect username/password." });

    if (!username || !password || !hasUser(users, username)) {
        invalid();
        return;
    }
    let verified = false;
    try {
        verified = await argon2.verify(users[username].password, password);
    } catch (_) {
        verified = false;
    }
    if (!verified) {
        invalid();
        return;
    }

    res.json({ user: signIn(req, username) });
});

router.get("/me", (req, res) => {
    if (!req.session.user) {
        res.json({ authenticated: false });
        return;
    }
    res.json({ authenticated: true, user: req.session.user });
});

router.post("/logout", (req, res) => {
    if (req.session.user) delete req.session.user;
    res.json({ success: true });
});

// Public: the home page loads the leaderboard before sign-in.
router.get("/leaderboard", (req, res) => {
    res.json({ players: getLeaderboard(10) });
});

module.exports = router;
