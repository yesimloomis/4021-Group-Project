/* Standalone Demo Mode Simulation (isolated from production game logic) */
window.MockBackend = (function () {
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

  const INITIAL_CHARS = [
    { id: "char_1", position: { x: 1, y: 1 }, direction: "right" },
    { id: "char_2", position: { x: 3, y: 2 }, direction: "down" },
    { id: "char_3", position: { x: 5, y: 3 }, direction: "left" },
    { id: "char_4", position: { x: 8, y: 1 }, direction: "down" },
    { id: "char_5", position: { x: 2, y: 5 }, direction: "right" },
    { id: "char_6", position: { x: 8, y: 4 }, direction: "left" },
    { id: "char_7", position: { x: 6, y: 6 }, direction: "up" },
    { id: "char_8", position: { x: 1, y: 7 }, direction: "right" }
  ];

  const INITIAL_DOCS = [
    { id: "doc_1", position: { x: 4, y: 1 }, collected: false },
    { id: "doc_2", position: { x: 7, y: 5 }, collected: false },
    { id: "doc_3", position: { x: 3, y: 6 }, collected: false }
  ];

  const EXIT_POS = { x: 9, y: 7 };
  const DIRS = [
    { name: "up", dx: 0, dy: -1 },
    { name: "down", dx: 0, dy: 1 },
    { name: "left", dx: -1, dy: 0 },
    { name: "right", dx: 1, dy: 0 }
  ];

  function createSession(role, handlers) {
    let timerId = null;
    let ended = false;
    const startTime = Date.now();
    const durationLimit = 180000;

    const characters = INITIAL_CHARS.map((c) => ({
      id: c.id,
      position: { x: c.position.x, y: c.position.y },
      direction: c.direction
    }));
    const documents = INITIAL_DOCS.map((d) => ({
      id: d.id,
      position: { x: d.position.x, y: d.position.y },
      collected: false
    }));

    const spyCharId = "char_4";
    const recentVisits = {}; // docId -> { charId: timestamp }
    documents.forEach((d) => { recentVisits[d.id] = {}; });

    const stats = {
      documentsCollected: 0,
      scansUsed: 0,
      correctArrests: 0,
      incorrectArrests: 0,
      blendUses: 0
    };

    let cheatUsedEver = false;
    let cheatEnabled = false;
    let blendRemainingMs = 0;
    let blendCooldownMs = 0;
    let scansRemaining = 2;
    let arrestsRemaining = 2;
    let lastSpyMoveAt = 0;

    function isWalkable(x, y, ignoreCharId) {
      if (y < 0 || y >= MAP.length || x < 0 || x >= MAP[0].length) return false;
      if (MAP[y][x] === 1) return false;
      return !characters.some(
        (c) => c.id !== ignoreCharId && c.position.x === x && c.position.y === y
      );
    }

    function recordVisits() {
      const now = Date.now();
      documents.forEach((doc) => {
        characters.forEach((c) => {
          const dist = Math.abs(c.position.x - doc.position.x) + Math.abs(c.position.y - doc.position.y);
          if (dist <= 2) {
            recentVisits[doc.id][c.id] = now;
          }
        });
      });
    }

    function getPublicState() {
      const elapsed = Date.now() - startTime;
      const remainingMs = Math.max(0, durationLimit - elapsed);
      const unlocked = documents.every((d) => d.collected);
      return {
        matchId: "demo_match_001",
        status: ended ? "ended" : "playing",
        serverTime: Date.now(),
        remainingMs,
        characters: characters.map((c) => ({
          id: c.id,
          position: { x: c.position.x, y: c.position.y },
          direction: c.direction
        })),
        documents: documents.map((d) => ({
          id: d.id,
          position: { x: d.position.x, y: d.position.y },
          collected: d.collected
        })),
        exit: {
          position: { x: EXIT_POS.x, y: EXIT_POS.y },
          unlocked
        }
      };
    }

    function getPrivateState() {
      if (role === "spy") {
        return {
          role: "spy",
          controlledCharacterId: spyCharId,
          blendRemainingMs,
          blendCooldownMs,
          cheatEnabled
        };
      }
      const detState = {
        role: "detective",
        scansRemaining,
        arrestsRemaining,
        cheatEnabled
      };
      if (cheatEnabled) {
        detState.revealedSpyCharacterId = spyCharId;
      }
      return detState;
    }

    function emitState() {
      if (ended) return;
      handlers.onState({
        publicState: getPublicState(),
        privateState: getPrivateState()
      });
    }

    function finishMatch(winner, reason) {
      if (ended) return;
      ended = true;
      clearInterval(timerId);
      handlers.onMatchEnd({
        winner,
        reason,
        durationMs: Date.now() - startTime,
        statistics: { ...stats },
        leaderboardEligible: false
      });
    }

    function stepNpc(char) {
      if (Math.random() < 0.25) return; // occasional pause
      const shuffled = DIRS.slice().sort(() => Math.random() - 0.5);
      for (const d of shuffled) {
        const nx = char.position.x + d.dx;
        const ny = char.position.y + d.dy;
        if (isWalkable(nx, ny, char.id)) {
          char.position.x = nx;
          char.position.y = ny;
          char.direction = d.name;
          break;
        }
      }
    }

    function start() {
      recordVisits();
      handlers.onMatchStart({
        matchId: "demo_match_001",
        map: MAP,
        publicState: getPublicState(),
        privateState: getPrivateState()
      });

      let tickCount = 0;
      timerId = setInterval(() => {
        if (ended) return;
        tickCount += 1;

        if (blendRemainingMs > 0) blendRemainingMs = Math.max(0, blendRemainingMs - 200);
        if (blendCooldownMs > 0) blendCooldownMs = Math.max(0, blendCooldownMs - 200);

        // Move NPCs every 600ms (every 3rd 200ms tick)
        if (tickCount % 3 === 0) {
          characters.forEach((c) => {
            const isPlayerSpy = role === "spy" && c.id === spyCharId;
            if (!isPlayerSpy || blendRemainingMs > 0) {
              stepNpc(c);
            }
          });
          recordVisits();

          if (role === "spy" && blendRemainingMs > 0) {
            const spy = characters.find((c) => c.id === spyCharId);
            const unlocked = documents.every((d) => d.collected);
            if (unlocked && spy && spy.position.x === EXIT_POS.x && spy.position.y === EXIT_POS.y) {
              emitState();
              finishMatch("spy", "spy_escaped");
              return;
            }
          }
        }

        const elapsed = Date.now() - startTime;
        if (elapsed >= durationLimit) {
          finishMatch("detective", "time_expired");
          return;
        }

        emitState();
      }, 200);
    }

    function stop() {
      ended = true;
      if (timerId) clearInterval(timerId);
    }

    function handleAction(event, payload, ack) {
      if (ended) {
        if (ack) ack({ ok: false, code: "MATCH_ENDED", message: "Match has already ended." });
        return;
      }

      if (event === "cheat:toggle") {
        cheatEnabled = Boolean(payload && payload.enabled);
        if (cheatEnabled) {
          cheatUsedEver = true;
          if (role === "spy") blendCooldownMs = 0;
        }
        emitState();
        if (ack) ack({ ok: true });
        return;
      }

      if (event === "spy:move" && role === "spy") {
        if (blendRemainingMs > 0) {
          if (ack) ack({ ok: false, code: "BLENDING", message: "Blend In is active." });
          return;
        }
        const now = Date.now();
        const minGap = cheatEnabled ? 150 : 300;
        if (now - lastSpyMoveAt < minGap - 20) {
          if (ack) ack({ ok: false, code: "THROTTLED", message: "Moving too fast." });
          return;
        }
        const dir = DIRS.find((d) => d.name === payload.direction);
        if (!dir) {
          if (ack) ack({ ok: false, code: "INVALID_DIRECTION", message: "Invalid direction." });
          return;
        }
        const spy = characters.find((c) => c.id === spyCharId);
        const nx = spy.position.x + dir.dx;
        const ny = spy.position.y + dir.dy;
        if (!isWalkable(nx, ny, spy.id)) {
          if (ack) ack({ ok: false, code: "BLOCKED", message: "Tile is blocked." });
          return;
        }
        spy.position.x = nx;
        spy.position.y = ny;
        spy.direction = dir.name;
        lastSpyMoveAt = now;
        recordVisits();

        const unlocked = documents.every((d) => d.collected);
        if (unlocked && spy.position.x === EXIT_POS.x && spy.position.y === EXIT_POS.y) {
          emitState();
          if (ack) ack({ ok: true });
          finishMatch("spy", "spy_escaped");
          return;
        }

        emitState();
        if (ack) ack({ ok: true });
        return;
      }

      if (event === "spy:collect" && role === "spy") {
        const spy = characters.find((c) => c.id === spyCharId);
        let doc = documents.find((d) => d.id === payload.documentId && !d.collected);
        if (!doc && cheatEnabled) {
          doc = documents.find((d) => !d.collected);
        }
        if (!doc) {
          if (ack) ack({ ok: false, code: "NO_DOCUMENT", message: "No uncollected document found." });
          return;
        }
        const dist = Math.abs(spy.position.x - doc.position.x) + Math.abs(spy.position.y - doc.position.y);
        if (!cheatEnabled && dist > 1) {
          if (ack) ack({ ok: false, code: "TOO_FAR", message: "Move next to a document to collect it." });
          return;
        }
        doc.collected = true;
        stats.documentsCollected += 1;
        handlers.onEffect({
          type: "document_collected",
          documentId: doc.id,
          position: { x: doc.position.x, y: doc.position.y }
        });
        emitState();
        if (ack) ack({ ok: true });
        return;
      }

      if (event === "spy:blend" && role === "spy") {
        if (blendRemainingMs > 0) {
          if (ack) ack({ ok: false, code: "ACTIVE", message: "Blend In is already active." });
          return;
        }
        if (!cheatEnabled && blendCooldownMs > 0) {
          if (ack) ack({ ok: false, code: "COOLDOWN", message: "Blend In is on cooldown." });
          return;
        }
        blendRemainingMs = 3000;
        blendCooldownMs = cheatEnabled ? 0 : 15000;
        stats.blendUses += 1;
        emitState();
        if (ack) ack({ ok: true });
        return;
      }

      if (event === "detective:scan" && role === "detective") {
        if (scansRemaining <= 0) {
          if (ack) ack({ ok: false, code: "NO_SCANS", message: "No scans remaining." });
          return;
        }
        const doc = documents.find((d) => d.id === payload.documentId);
        if (!doc) {
          if (ack) ack({ ok: false, code: "INVALID_DOC", message: "Select a valid document zone." });
          return;
        }
        scansRemaining -= 1;
        stats.scansUsed += 1;
        const now = Date.now();
        const affected = Object.keys(recentVisits[doc.id]).filter(
          (cid) => now - recentVisits[doc.id][cid] <= 5000
        );
        handlers.onEffect({
          type: "scan",
          documentId: doc.id,
          position: { x: doc.position.x, y: doc.position.y },
          affectedCharacterIds: affected,
          durationMs: 1800
        });
        emitState();
        if (ack) ack({ ok: true });
        return;
      }

      if (event === "detective:arrest" && role === "detective") {
        if (!cheatEnabled && arrestsRemaining <= 0) {
          if (ack) ack({ ok: false, code: "NO_ARRESTS", message: "No arrest attempts remaining." });
          return;
        }
        const target = characters.find((c) => c.id === payload.characterId);
        if (!target) {
          if (ack) ack({ ok: false, code: "INVALID_CHAR", message: "Select a suspect first." });
          return;
        }
        const correct = target.id === spyCharId;
        if (!cheatEnabled) arrestsRemaining -= 1;
        if (correct) {
          stats.correctArrests += 1;
        } else {
          stats.incorrectArrests += 1;
        }
        handlers.onEffect({
          type: "arrest",
          characterId: target.id,
          correct
        });
        emitState();
        if (ack) ack({ ok: true });

        if (correct) {
          setTimeout(() => finishMatch("detective", "spy_arrested"), 600);
        } else if (!cheatEnabled && arrestsRemaining <= 0) {
          setTimeout(() => finishMatch("spy", "incorrect_arrests"), 600);
        }
        return;
      }

      if (ack) ack({ ok: false, code: "INVALID_ACTION", message: "Action not allowed." });
    }

    return { start, stop, handleAction };
  }

  return {
    MAP,
    createSession,
    SAMPLE_LEADERBOARD: [
      { username: "agent007", wins: 5, losses: 2, gamesPlayed: 7 },
      { username: "shadow_fox", wins: 4, losses: 3, gamesPlayed: 7 },
      { username: "inspector_k", wins: 2, losses: 4, gamesPlayed: 6 }
    ]
  };
})();
