// Adapted from Lab 6 Rock, Paper, Scissors! (http server + Socket.IO setup)
// and Lab 5 Game Room (Express + express-session middleware).
// Entry point: node server.js, then open http://localhost:8000

const express = require("express");
const session = require("express-session");
const { createServer } = require("http");
const { Server } = require("socket.io");
const authRouter = require("./server/auth");
const lobby = require("./server/lobby");

const app = express();

app.use(express.static("public"));
app.use(express.json());

// Lab 5 used a 5-minute cookie; raised to 30 minutes so a session cannot
// expire during a match (socket traffic does not refresh the cookie).
const gameSession = session({
    secret: "the-double-agent",
    resave: false,
    saveUninitialized: false,
    rolling: true,
    cookie: { maxAge: 30 * 60 * 1000 }
});
app.use(gameSession);

app.use("/api", authRouter);

// Malformed JSON bodies and unexpected errors still answer with { message }.
app.use((err, req, res, next) => {
    if (res.headersSent) {
        next(err);
        return;
    }
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error(err);
    res.status(status).json({
        message: status >= 500 ? "Internal server error." : "Invalid request."
    });
});

const httpServer = createServer(app);
const io = new Server(httpServer);
lobby.init(io, gameSession);

httpServer.listen(8000, () => {
    console.log("The Double Agent server is running at http://localhost:8000");
});

module.exports = { gameSession, io };
