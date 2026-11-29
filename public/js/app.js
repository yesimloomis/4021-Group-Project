/* Main Application Controller for The Double Agent */
(function () {
  const state = {
    view: "home",
    authMode: "login",
    user: null,
    demoRole: null,
    mockSession: null,
    publicState: null,
    privateState: null,
    selectedCharId: null,
    selectedDocId: null,
    matchmakingPending: false,
    matchmakingAttemptId: 0,
    toastTimer: null,
    overlayTimer: null
  };

  // Audio assets (unlocked on first user interaction)
  let soundMuted = false;
  let prevExitUnlocked = false;
  let prevBlendActive = false;

  const sounds = {
    collect: new Audio("assets/sounds/collect.wav"),
    scan: new Audio("assets/sounds/scan.wav"),
    arrest: new Audio("assets/sounds/arrest.wav"),
    unlock: new Audio("assets/sounds/unlock.wav")
  };

  function playSound(name) {
    if (soundMuted) return;
    const audio = sounds[name];
    if (!audio) return;
    try {
      audio.currentTime = 0;
      const p = audio.play();
      if (p && typeof p.catch === "function") p.catch(() => {});
    } catch (_) {}
  }

  // DOM References
  const views = {
    home: document.getElementById("view-home"),
    lobby: document.getElementById("view-lobby"),
    game: document.getElementById("view-game"),
    results: document.getElementById("view-results")
  };

  const els = {
    userBar: document.getElementById("user-bar"),
    homeUsername: document.getElementById("home-username"),
    btnLogout: document.getElementById("btn-logout"),
    authPanel: document.getElementById("auth-panel"),
    playPanel: document.getElementById("play-panel"),
    tabLogin: document.getElementById("tab-login"),
    tabRegister: document.getElementById("tab-register"),
    authForm: document.getElementById("auth-form"),
    authUsername: document.getElementById("auth-username"),
    authPassword: document.getElementById("auth-password"),
    authError: document.getElementById("auth-error"),
    btnAuthSubmit: document.getElementById("btn-auth-submit"),
    btnFindMatch: document.getElementById("btn-find-match"),
    homeStatus: document.getElementById("home-status"),
    btnRefreshLb: document.getElementById("btn-refresh-lb"),
    homeLbBody: document.getElementById("home-leaderboard-body"),
    homeLbError: document.getElementById("home-leaderboard-error"),

    lobbyUsername: document.getElementById("lobby-username"),
    lobbyMessage: document.getElementById("lobby-message"),
    btnCancelMatch: document.getElementById("btn-cancel-match"),

    canvas: document.getElementById("game-canvas"),
    badgeDemo: document.getElementById("badge-demo"),
    badgeCheat: document.getElementById("badge-cheat"),
    btnMute: document.getElementById("btn-mute"),
    connStatus: document.getElementById("connection-status"),
    roleOverlay: document.getElementById("role-overlay"),
    roleOverlayTitle: document.getElementById("role-overlay-title"),
    roleOverlayDesc: document.getElementById("role-overlay-desc"),
    gameToast: document.getElementById("game-toast"),
    hudTimer: document.getElementById("hud-timer"),
    hudRole: document.getElementById("hud-role"),
    hudObjective: document.getElementById("hud-objective"),
    hudSpyPanel: document.getElementById("hud-spy-panel"),
    hudDetPanel: document.getElementById("hud-detective-panel"),
    hudDocsCount: document.getElementById("hud-docs-count"),
    hudBlendStatus: document.getElementById("hud-blend-status"),
    btnSpyCollect: document.getElementById("btn-spy-collect"),
    btnSpyBlend: document.getElementById("btn-spy-blend"),
    hudSelectedChar: document.getElementById("hud-selected-char"),
    hudSelectedDoc: document.getElementById("hud-selected-doc"),
    hudScansLeft: document.getElementById("hud-scans-left"),
    hudArrestsLeft: document.getElementById("hud-arrests-left"),
    btnDetScan: document.getElementById("btn-det-scan"),
    btnDetArrest: document.getElementById("btn-det-arrest"),
    controlHints: document.getElementById("control-hints"),

    resultsOutcome: document.getElementById("results-outcome"),
    resultsReason: document.getElementById("results-reason"),
    resultsEligibility: document.getElementById("results-eligibility"),
    statWinner: document.getElementById("stat-winner"),
    statDuration: document.getElementById("stat-duration"),
    statDocs: document.getElementById("stat-docs"),
    statScans: document.getElementById("stat-scans"),
    statCorrectArrests: document.getElementById("stat-correct-arrests"),
    statIncorrectArrests: document.getElementById("stat-incorrect-arrests"),
    statBlends: document.getElementById("stat-blends"),
    resultsLbBody: document.getElementById("results-leaderboard-body"),
    btnPlayAgain: document.getElementById("btn-play-again"),
    btnReturnHome: document.getElementById("btn-return-home")
  };

  function switchView(name) {
    state.view = name;
    Object.keys(views).forEach((k) => {
      views[k].classList.toggle("active", k === name);
    });
  }

  function showToast(message, type) {
    if (state.toastTimer) clearTimeout(state.toastTimer);
    els.gameToast.textContent = message;
    els.gameToast.className = `game-toast toast-${type || "info"}`;
    state.toastTimer = setTimeout(() => {
      els.gameToast.classList.add("hidden");
    }, 2800);
  }

  function formatTime(ms) {
    const totalSec = Math.max(0, Math.ceil((ms || 0) / 1000));
    const m = String(Math.floor(totalSec / 60)).padStart(2, "0");
    const s = String(totalSec % 60).padStart(2, "0");
    return `${m}:${s}`;
  }

  function setAuthError(msg) {
    if (!msg) {
      els.authError.classList.add("hidden");
      els.authError.textContent = "";
    } else {
      els.authError.textContent = msg;
      els.authError.classList.remove("hidden");
    }
  }

  function setHomeStatus(msg) {
    if (!msg) {
      els.homeStatus.classList.add("hidden");
      els.homeStatus.textContent = "";
    } else {
      els.homeStatus.textContent = msg;
      els.homeStatus.classList.remove("hidden");
    }
  }

  function updateAuthUI() {
    if (state.user) {
      els.userBar.classList.remove("hidden");
      els.homeUsername.textContent = state.user.username;
      els.lobbyUsername.textContent = state.user.username;
      els.authPanel.classList.add("hidden");
      els.playPanel.classList.remove("hidden");
    } else {
      els.userBar.classList.add("hidden");
      els.authPanel.classList.remove("hidden");
      els.playPanel.classList.add("hidden");
    }
  }

  async function apiRequest(url, options) {
    const res = await fetch(url, {
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      ...options
    });
    let data = {};
    try {
      data = await res.json();
    } catch (_) {}
    if (!res.ok) {
      throw new Error(data.message || `Request failed (${res.status})`);
    }
    return data;
  }

  async function checkSession() {
    try {
      const data = await apiRequest("/api/me", { method: "GET" });
      state.user = data.authenticated ? data.user : null;
      updateAuthUI();
    } catch (_) {
      state.user = null;
      updateAuthUI();
    }
  }

  function renderLeaderboard(tbody, players) {
    if (!players || players.length === 0) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted center">No ranked matches yet.</td></tr>';
      return;
    }
    tbody.innerHTML = players
      .map(
        (p, idx) => `
      <tr>
        <td>${idx + 1}</td>
        <td><strong>${escapeHtml(p.username)}</strong></td>
        <td class="accent-teal">${p.wins}</td>
        <td>${p.losses}</td>
        <td>${p.gamesPlayed}</td>
      </tr>`
      )
      .join("");
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  async function loadLeaderboard(target) {
    if (state.demoRole) {
      renderLeaderboard(target || els.homeLbBody, window.MockBackend.SAMPLE_LEADERBOARD);
      return;
    }
    els.homeLbError.classList.add("hidden");
    try {
      const data = await apiRequest("/api/leaderboard", { method: "GET" });
      renderLeaderboard(target || els.homeLbBody, data.players || []);
    } catch (err) {
      if (!target || target === els.homeLbBody) {
        els.homeLbError.textContent = "Unable to load leaderboard.";
        els.homeLbError.classList.remove("hidden");
      }
      (target || els.homeLbBody).innerHTML =
        '<tr><td colspan="5" class="muted center">Unavailable</td></tr>';
    }
  }

  // ==================== GAMEPLAY HANDLERS ====================
  function showRoleReveal(role) {
    if (state.overlayTimer) clearTimeout(state.overlayTimer);
    if (role === "spy") {
      els.roleOverlayTitle.textContent = "YOU ARE THE SPY";
      els.roleOverlayTitle.className = "accent-gold";
      els.roleOverlayDesc.textContent =
        "Collect all three confidential documents and escape through the exit without being arrested.";
    } else {
      els.roleOverlayTitle.textContent = "YOU ARE THE DETECTIVE";
      els.roleOverlayTitle.className = "accent-teal";
      els.roleOverlayDesc.textContent =
        "Observe all eight characters, scan document zones, and arrest the Spy before they escape.";
    }
    els.roleOverlay.classList.remove("hidden");
    state.overlayTimer = setTimeout(() => {
      els.roleOverlay.classList.add("hidden");
    }, 2400);
  }

  function updateHUD() {
    const pub = state.publicState;
    const priv = state.privateState;
    if (!pub || !priv) return;

    // Timer
    els.hudTimer.textContent = formatTime(pub.remainingMs);
    els.hudTimer.classList.toggle("warning", pub.remainingMs <= 30000);

    // Cheat indicator
    els.badgeCheat.classList.toggle("hidden", !priv.cheatEnabled);

    // Role-specific HUD
    if (priv.role === "spy") {
      els.hudRole.textContent = "SPY";
      els.hudRole.className = "hud-value accent-gold";
      const collected = (pub.documents || []).filter((d) => d.collected).length;
      const total = (pub.documents || []).length || 3;
      els.hudDocsCount.textContent = `${collected} / ${total}`;
      els.hudObjective.textContent =
        pub.exit && pub.exit.unlocked
          ? "All documents acquired! Reach the EXIT."
          : "Collect 3 documents, then reach the exit.";

      els.hudSpyPanel.classList.remove("hidden");
      els.hudDetPanel.classList.add("hidden");

      if (priv.blendRemainingMs > 0) {
        els.hudBlendStatus.textContent = `Active (${Math.ceil(priv.blendRemainingMs / 1000)}s)`;
        els.btnSpyBlend.disabled = true;
      } else if (!priv.cheatEnabled && priv.blendCooldownMs > 0) {
        els.hudBlendStatus.textContent = `Cooldown (${Math.ceil(priv.blendCooldownMs / 1000)}s)`;
        els.btnSpyBlend.disabled = true;
      } else {
        els.hudBlendStatus.textContent = "Ready";
        els.btnSpyBlend.disabled = false;
      }

      const canCollect = Boolean(window.GameControls.findCollectibleDocument(pub, priv));
      els.btnSpyCollect.disabled = !canCollect;
      els.controlHints.textContent =
        "WASD / Arrows: Move · E: Collect Document · B: Blend In · C: Cheat Mode";
    } else {
      els.hudRole.textContent = "DETECTIVE";
      els.hudRole.className = "hud-value accent-teal";
      els.hudObjective.textContent =
        "Click suspects (1–8) to arrest, or click documents to scan recent visitors.";

      els.hudSpyPanel.classList.add("hidden");
      els.hudDetPanel.classList.remove("hidden");

      els.hudSelectedChar.textContent = state.selectedCharId
        ? `Agent #${state.selectedCharId.replace("char_", "")}`
        : "None";
      els.hudSelectedDoc.textContent = state.selectedDocId
        ? state.selectedDocId.replace("doc_", "Zone #")
        : "None";

      els.hudScansLeft.textContent = String(priv.scansRemaining);
      els.hudArrestsLeft.textContent = priv.cheatEnabled
        ? "∞"
        : String(priv.arrestsRemaining);

      els.btnDetScan.disabled = !state.selectedDocId || priv.scansRemaining <= 0;
      els.btnDetArrest.disabled =
        !state.selectedCharId || (!priv.cheatEnabled && priv.arrestsRemaining <= 0);

      document.querySelectorAll(".btn-zone[data-doc-id]").forEach((btn) => {
        const isSelected = btn.getAttribute("data-doc-id") === state.selectedDocId;
        btn.classList.toggle("active", isSelected);
        btn.setAttribute("aria-pressed", String(isSelected));
      });

      els.controlHints.textContent =
        "Click Character: Select Suspect · Click Document: Select Scan Zone · C: Cheat Mode";
    }
  }

  function handleMatchStart(data) {
    // Reject stale match:start events if the player already canceled matchmaking or logged out
    if (!state.demoRole && (!state.user || (state.view !== "lobby" && !state.matchmakingPending))) {
      if (window.GameSocket.isConnected()) {
        window.GameSocket.emit("match:leave", {}, () => {});
      }
      return;
    }

    state.matchmakingPending = false;
    setMatchButtonsDisabled(false);
    state.publicState = data.publicState;
    state.privateState = data.privateState;
    state.selectedCharId = null;
    state.selectedDocId = null;
    prevExitUnlocked = Boolean(data.publicState && data.publicState.exit && data.publicState.exit.unlocked);
    prevBlendActive = false;

    window.GameRenderer.reset();
    window.GameRenderer.setMap(data.map);
    window.GameRenderer.setState(data.publicState, data.privateState);

    els.connStatus.textContent = state.demoRole ? "Local Simulation" : "Opponent Connected";
    els.connStatus.className = "status-pill status-ok";
    els.badgeDemo.classList.toggle("hidden", !state.demoRole);

    switchView("game");
    updateHUD();
    showRoleReveal(data.privateState.role);
  }

  function handleGameState(data) {
    state.publicState = data.publicState;
    state.privateState = data.privateState;

    // Play door unlock sound when exit transitions from locked to unlocked
    const nowUnlocked = Boolean(data.publicState && data.publicState.exit && data.publicState.exit.unlocked);
    if (nowUnlocked && !prevExitUnlocked) {
      playSound("unlock");
      showToast("The study exit door has been unlocked!", "info");
    }
    prevExitUnlocked = nowUnlocked;

    // Trigger Spy-only visual transition when Blend In activates
    const nowBlending = Boolean(
      data.privateState &&
      data.privateState.role === "spy" &&
      data.privateState.blendRemainingMs > 0
    );
    if (nowBlending && !prevBlendActive) {
      window.GameRenderer.addEffect({
        type: "blend",
        characterId: data.privateState.controlledCharacterId
      });
    }
    prevBlendActive = nowBlending;

    window.GameRenderer.setState(data.publicState, data.privateState);
    updateHUD();
  }

  function handleGameEffect(effect) {
    window.GameRenderer.addEffect(effect);
    if (effect.type === "document_collected") {
      playSound("collect");
      showToast("A confidential document was collected!", "gold");
    } else if (effect.type === "scan") {
      playSound("scan");
      const count = (effect.affectedCharacterIds || []).length;
      showToast(
        count > 0
          ? `Scan complete: ${count} suspect(s) recently near zone.`
          : "Scan complete: No recent visitors detected.",
        "info"
      );
    } else if (effect.type === "arrest") {
      playSound("arrest");
      if (effect.correct) {
        showToast("Target arrested — Spy apprehended!", "info");
      } else {
        showToast("Innocent! That character is not the Spy.", "danger");
      }
    }
  }

  function describeReason(reason) {
    switch (reason) {
      case "spy_escaped":
        return "The Spy collected all three documents and escaped.";
      case "spy_arrested":
        return "The Detective identified and arrested the Spy.";
      case "time_expired":
        return "Time expired before the Spy could escape.";
      case "incorrect_arrests":
        return "The Detective made two incorrect arrest attempts.";
      case "opponent_disconnected":
        return "Your opponent disconnected. Match ended without competitive points.";
      default:
        return "The match has concluded.";
    }
  }

  function handleMatchEnd(data) {
    state.matchmakingPending = false;
    setMatchButtonsDisabled(false);

    const myRole = state.privateState ? state.privateState.role : null;
    if (data.reason === "opponent_disconnected") {
      els.resultsOutcome.textContent = "MATCH ENDED";
      els.resultsOutcome.className = "accent-gold";
    } else if (myRole && data.winner === myRole) {
      els.resultsOutcome.textContent = "VICTORY";
      els.resultsOutcome.className = "accent-teal";
    } else {
      els.resultsOutcome.textContent = "DEFEAT";
      els.resultsOutcome.className = "accent-danger";
    }

    els.resultsReason.textContent = describeReason(data.reason);
    const isCompetitive = !state.demoRole && Boolean(data.leaderboardEligible);
    if (state.demoRole) {
      els.resultsEligibility.textContent =
        "Unranked demo match — simulated results do not affect the leaderboard.";
    } else if (isCompetitive) {
      els.resultsEligibility.textContent = "Competitive match — leaderboard updated.";
    } else {
      els.resultsEligibility.textContent =
        "Unranked match (cheat mode enabled or opponent disconnected).";
    }

    const stats = data.statistics || {};
    els.statWinner.textContent = data.winner ? data.winner.toUpperCase() : "None";
    els.statDuration.textContent = formatTime(data.durationMs || 0);
    els.statDocs.textContent = `${stats.documentsCollected ?? 0} / 3`;
    els.statScans.textContent = String(stats.scansUsed ?? 0);
    els.statCorrectArrests.textContent = String(stats.correctArrests ?? 0);
    els.statIncorrectArrests.textContent = String(stats.incorrectArrests ?? 0);
    els.statBlends.textContent = String(stats.blendUses ?? 0);

    switchView("results");
    loadLeaderboard(els.resultsLbBody);
  }

  function sendAction(event, payload) {
    const onAck = (ack) => {
      if (ack && !ack.ok && ack.message && ack.code !== "THROTTLED") {
        showToast(ack.message, "danger");
      }
    };

    if (state.demoRole && state.mockSession) {
      state.mockSession.handleAction(event, payload, onAck);
    } else {
      window.GameSocket.emit(event, payload, onAck);
    }
  }

  function setMatchButtonsDisabled(disabled) {
    if (els.btnFindMatch) els.btnFindMatch.disabled = disabled;
    if (els.btnPlayAgain) els.btnPlayAgain.disabled = disabled;
  }

  function cancelPendingMatchmaking(notifyServer) {
    const wasPending = state.matchmakingPending || state.view === "lobby";
    state.matchmakingAttemptId += 1;
    state.matchmakingPending = false;
    setMatchButtonsDisabled(false);

    if (notifyServer && wasPending && window.GameSocket.isConnected()) {
      window.GameSocket.emit("match:leave", {}, () => {});
    }
  }

  function ensureSocketConnected() {
    return window.GameSocket.connect({
      onConnect: () => {
        els.connStatus.textContent = "Connected";
        els.connStatus.className = "status-pill status-ok";
      },
      onDisconnect: () => {
        els.connStatus.textContent = "Disconnected";
        els.connStatus.className = "status-pill status-warn";
        if (state.view === "lobby" && !state.matchmakingPending) {
          switchView("home");
          setHomeStatus("Disconnected from the game server.");
        } else if (state.view === "game") {
          showToast("Connection lost. Attempting to reconnect...", "danger");
        }
      },
      onConnectionError: (msg) => {
        if (state.view === "home") {
          setHomeStatus(msg);
        }
      },
      onWaiting: (data) => {
        els.lobbyMessage.textContent = (data && data.message) || "Waiting for opponent";
      },
      onMatchStart: handleMatchStart,
      onState: handleGameState,
      onEffect: handleGameEffect,
      onMatchEnd: handleMatchEnd,
      onOpponentDisconnected: (data) => {
        els.connStatus.textContent = "Opponent Disconnected";
        els.connStatus.className = "status-pill status-warn";
        showToast((data && data.message) || "Your opponent disconnected.", "danger");
      }
    });
  }

  async function startMatchmaking() {
    setHomeStatus("");
    if (state.demoRole) {
      startDemo(state.demoRole);
      return;
    }
    if (!state.user) {
      setHomeStatus("Please sign in first.");
      return;
    }
    if (state.matchmakingPending || state.view === "lobby") {
      return;
    }

    const attemptId = ++state.matchmakingAttemptId;
    state.matchmakingPending = true;
    setMatchButtonsDisabled(true);

    switchView("lobby");
    els.lobbyMessage.textContent = window.GameSocket.isConnected()
      ? "Joining secure queue..."
      : "Connecting to secure server...";

    try {
      await ensureSocketConnected();
    } catch (err) {
      if (attemptId !== state.matchmakingAttemptId) return;
      state.matchmakingPending = false;
      setMatchButtonsDisabled(false);
      switchView("home");
      setHomeStatus((err && err.message) || "Unable to connect to game server.");
      return;
    }

    // Abort if user canceled or logged out while waiting for connection
    if (attemptId !== state.matchmakingAttemptId || !state.matchmakingPending || !state.user) {
      return;
    }

    els.lobbyMessage.textContent = "Joining secure queue...";
    window.GameSocket.emit("match:join", {}, (ack) => {
      if (attemptId !== state.matchmakingAttemptId || !state.user) {
        if (ack && ack.ok && window.GameSocket.isConnected()) {
          window.GameSocket.emit("match:leave", {}, () => {});
        }
        return;
      }

      state.matchmakingPending = false;
      setMatchButtonsDisabled(false);

      if (!ack || !ack.ok) {
        switchView("home");
        setHomeStatus((ack && ack.message) || "Unable to join matchmaking.");
      }
    });
  }

  function startDemo(role) {
    if (state.mockSession) state.mockSession.stop();
    state.demoRole = role;
    state.mockSession = window.MockBackend.createSession(role, {
      onMatchStart: handleMatchStart,
      onState: handleGameState,
      onEffect: handleGameEffect,
      onMatchEnd: handleMatchEnd
    });
    state.mockSession.start();
  }

  // ==================== EVENT BINDINGS ====================
  function bindUI() {
    els.tabLogin.addEventListener("click", () => {
      state.authMode = "login";
      els.tabLogin.classList.add("active");
      els.tabRegister.classList.remove("active");
      els.tabLogin.setAttribute("aria-selected", "true");
      els.tabRegister.setAttribute("aria-selected", "false");
      els.btnAuthSubmit.textContent = "Sign In";
      setAuthError("");
    });

    els.tabRegister.addEventListener("click", () => {
      state.authMode = "register";
      els.tabRegister.classList.add("active");
      els.tabLogin.classList.remove("active");
      els.tabRegister.setAttribute("aria-selected", "true");
      els.tabLogin.setAttribute("aria-selected", "false");
      els.btnAuthSubmit.textContent = "Create Account";
      setAuthError("");
    });

    els.authForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      setAuthError("");
      const username = els.authUsername.value.trim();
      const password = els.authPassword.value;

      if (username.length < 3) {
        setAuthError("Username must be at least 3 characters.");
        return;
      }
      if (password.length < 6) {
        setAuthError("Password must be at least 6 characters.");
        return;
      }

      els.btnAuthSubmit.disabled = true;
      const endpoint = state.authMode === "register" ? "/api/register" : "/api/login";
      try {
        const data = await apiRequest(endpoint, {
          method: "POST",
          body: JSON.stringify({ username, password })
        });
        state.user = data.user;
        els.authPassword.value = "";
        updateAuthUI();
        loadLeaderboard(els.homeLbBody);
      } catch (err) {
        setAuthError(err.message);
      } finally {
        els.btnAuthSubmit.disabled = false;
      }
    });

    els.btnLogout.addEventListener("click", async () => {
      cancelPendingMatchmaking(true);
      try {
        await apiRequest("/api/logout", { method: "POST" });
      } catch (_) {}
      window.GameSocket.disconnect();
      state.user = null;
      state.publicState = null;
      state.privateState = null;
      state.selectedCharId = null;
      state.selectedDocId = null;
      setHomeStatus("");
      updateAuthUI();
      switchView("home");
    });

    els.btnFindMatch.addEventListener("click", startMatchmaking);
    els.btnRefreshLb.addEventListener("click", () => loadLeaderboard(els.homeLbBody));

    els.btnCancelMatch.addEventListener("click", () => {
      cancelPendingMatchmaking(true);
      switchView("home");
    });

    if (els.btnMute) {
      els.btnMute.addEventListener("click", () => {
        soundMuted = !soundMuted;
        els.btnMute.textContent = soundMuted ? "Sound: Off" : "Sound: On";
        els.btnMute.setAttribute("aria-pressed", String(soundMuted));
      });
    }

    els.btnPlayAgain.addEventListener("click", startMatchmaking);
    els.btnReturnHome.addEventListener("click", () => {
      if (state.mockSession) {
        state.mockSession.stop();
        state.mockSession = null;
      }
      state.demoRole = null;
      if (window.location.search) {
        window.history.replaceState({}, "", window.location.pathname);
      }
      switchView("home");
      loadLeaderboard(els.homeLbBody);
    });
  }

  // ==================== INIT ====================
  function init() {
    window.GameRenderer.init(els.canvas);
    window.GameControls.init({
      canvas: els.canvas,
      getContext: () => state,
      sendAction,
      onSelect: (charId, docId) => {
        state.selectedCharId = charId;
        state.selectedDocId = docId;
        window.GameRenderer.setSelection(charId, docId);
        updateHUD();
      },
      onFeedback: (msg, type) => showToast(msg, type)
    });

    bindUI();

    const params = new URLSearchParams(window.location.search);
    if (params.get("grid") === "1") {
      window.GameRenderer.toggleGridOverlay(true);
    }
    const demo = params.get("demo");
    if (demo === "spy" || demo === "detective") {
      startDemo(demo);
    } else {
      switchView("home");
      checkSession();
      loadLeaderboard(els.homeLbBody);
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
