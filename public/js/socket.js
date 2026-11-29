/* Socket.IO Client Wrapper (matches frozen backend contract) */
window.GameSocket = (function () {
  let socket = null;
  let handlers = {};
  let connectPromise = null;
  let pendingResolve = null;
  let pendingReject = null;

  function clearPending(err) {
    if (err && pendingReject) {
      pendingReject(err);
    }
    connectPromise = null;
    pendingResolve = null;
    pendingReject = null;
  }

  function registerListeners(sock) {
    sock.on("connect", () => {
      if (pendingResolve) {
        const res = pendingResolve;
        connectPromise = null;
        pendingResolve = null;
        pendingReject = null;
        res();
      }
      if (handlers.onConnect) handlers.onConnect();
    });

    sock.on("disconnect", (reason) => {
      if (handlers.onDisconnect) handlers.onDisconnect(reason);
    });

    sock.on("connect_error", (err) => {
      const message = (err && err.message) || "Unable to connect to game server.";
      if (pendingReject) {
        const rej = pendingReject;
        connectPromise = null;
        pendingResolve = null;
        pendingReject = null;
        rej(new Error(message));
      }
      if (handlers.onConnectionError) {
        handlers.onConnectionError(message);
      }
    });

    sock.on("match:waiting", (data) => {
      if (handlers.onWaiting) handlers.onWaiting(data);
    });

    sock.on("match:start", (data) => {
      if (handlers.onMatchStart) handlers.onMatchStart(data);
    });

    sock.on("game:state", (data) => {
      if (handlers.onState) handlers.onState(data);
    });

    sock.on("game:effect", (data) => {
      if (handlers.onEffect) handlers.onEffect(data);
    });

    sock.on("match:end", (data) => {
      if (handlers.onMatchEnd) handlers.onMatchEnd(data);
    });

    sock.on("match:opponentDisconnected", (data) => {
      if (handlers.onOpponentDisconnected) handlers.onOpponentDisconnected(data);
    });
  }

  function connect(eventHandlers) {
    handlers = eventHandlers || {};

    if (typeof window.io !== "function") {
      return Promise.reject(new Error("Game server is unavailable."));
    }

    if (socket && socket.connected) {
      return Promise.resolve();
    }

    if (connectPromise) {
      return connectPromise;
    }

    connectPromise = new Promise((resolve, reject) => {
      pendingResolve = resolve;
      pendingReject = reject;

      if (!socket) {
        socket = window.io({
          withCredentials: true,
          reconnectionAttempts: 5
        });
        registerListeners(socket);
      } else {
        socket.connect();
      }
    });

    return connectPromise;
  }

  function disconnect() {
    clearPending(new Error("Connection closed."));
    handlers = {};
    if (socket) {
      socket.removeAllListeners();
      socket.disconnect();
      socket = null;
    }
  }

  function emit(event, payload, callback) {
    if (!socket || !socket.connected) {
      if (callback) {
        callback({
          ok: false,
          code: "DISCONNECTED",
          message: "Not connected to the game server."
        });
      }
      return;
    }
    socket.emit(event, payload || {}, (ack) => {
      if (callback) {
        callback(ack || { ok: false, code: "NO_ACK", message: "No server response." });
      }
    });
  }

  function isConnected() {
    return Boolean(socket && socket.connected);
  }

  return { connect, disconnect, emit, isConnected };
})();
