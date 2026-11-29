/* Keyboard & Mouse Controls with Input Throttling */
window.GameControls = (function () {
  let getContext = null;
  let sendAction = null;
  let onSelect = null;
  let onFeedback = null;
  let lastMoveTime = 0;

  function isTypingInForm(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
  }

  function findCollectibleDocument(pub, priv) {
    if (!pub || !priv || priv.role !== "spy") return null;
    const uncollected = (pub.documents || []).filter((d) => !d.collected);
    if (uncollected.length === 0) return null;

    if (priv.cheatEnabled) {
      return uncollected[0].id;
    }

    const spy = (pub.characters || []).find((c) => c.id === priv.controlledCharacterId);
    if (!spy) return null;

    const adjacent = uncollected.find((d) => {
      const dist = Math.abs(spy.position.x - d.position.x) + Math.abs(spy.position.y - d.position.y);
      return dist <= 1;
    });
    return adjacent ? adjacent.id : null;
  }

  function handleKeyDown(e) {
    if (isTypingInForm(e.target)) return;
    const ctx = getContext ? getContext() : null;
    if (!ctx || ctx.view !== "game" || !ctx.privateState) return;

    const key = e.key.toLowerCase();
    const role = ctx.privateState.role;

    // Developer-only grid overlay toggle for collision alignment check
    if (key === "g") {
      e.preventDefault();
      const visible = window.GameRenderer.toggleGridOverlay();
      if (onFeedback) onFeedback(visible ? "Grid overlay enabled." : "Grid overlay hidden.", "info");
      return;
    }

    // Cheat toggle (both roles)
    if (key === "c") {
      e.preventDefault();
      sendAction("cheat:toggle", { enabled: !ctx.privateState.cheatEnabled });
      return;
    }

    if (role !== "spy") return;

    // Movement
    let direction = null;
    if (key === "w" || key === "arrowup") direction = "up";
    else if (key === "s" || key === "arrowdown") direction = "down";
    else if (key === "a" || key === "arrowleft") direction = "left";
    else if (key === "d" || key === "arrowright") direction = "right";

    if (direction) {
      e.preventDefault();
      const now = performance.now();
      const throttleMs = ctx.privateState.cheatEnabled ? 150 : 300;
      if (now - lastMoveTime < throttleMs) return;
      lastMoveTime = now;
      sendAction("spy:move", { direction });
      return;
    }

    // Collect document
    if (key === "e") {
      e.preventDefault();
      triggerSpyCollect();
      return;
    }

    // Blend In
    if (key === "b") {
      e.preventDefault();
      sendAction("spy:blend", {});
    }
  }

  function triggerSpyCollect() {
    const ctx = getContext ? getContext() : null;
    if (!ctx || !ctx.publicState || !ctx.privateState) return;
    const docId = findCollectibleDocument(ctx.publicState, ctx.privateState);
    if (!docId) {
      if (onFeedback) onFeedback("Move next to a document to collect it.", "danger");
      return;
    }
    sendAction("spy:collect", { documentId: docId });
  }

  function handleCanvasClick(e) {
    const ctx = getContext ? getContext() : null;
    if (!ctx || ctx.view !== "game" || !ctx.privateState) return;
    if (ctx.privateState.role !== "detective") return;

    const pt = window.GameRenderer.screenToCanvas(e.clientX, e.clientY);
    if (!pt) return;

    const char = window.GameRenderer.getCharacterAtCanvasPoint(pt.x, pt.y);
    if (char) {
      if (onSelect) onSelect(char.id, ctx.selectedDocId);
      return;
    }

    const tile = window.GameRenderer.screenToTile(e.clientX, e.clientY);
    if (!tile) return;

    const doc = window.GameRenderer.getDocumentAtTile(tile.x, tile.y);
    if (doc) {
      if (onSelect) onSelect(ctx.selectedCharId, doc.id);
    }
  }

  function init(options) {
    getContext = options.getContext;
    sendAction = options.sendAction;
    onSelect = options.onSelect;
    onFeedback = options.onFeedback;

    document.addEventListener("keydown", handleKeyDown);
    if (options.canvas) {
      options.canvas.addEventListener("click", handleCanvasClick);
    }

    // Role HUD buttons
    const btnCollect = document.getElementById("btn-spy-collect");
    const btnBlend = document.getElementById("btn-spy-blend");
    const btnScan = document.getElementById("btn-det-scan");
    const btnArrest = document.getElementById("btn-det-arrest");
    const btnCheat = document.getElementById("btn-cheat-toggle");

    if (btnCollect) btnCollect.addEventListener("click", triggerSpyCollect);
    if (btnBlend) btnBlend.addEventListener("click", () => sendAction("spy:blend", {}));
    if (btnScan) {
      btnScan.addEventListener("click", () => {
        const ctx = getContext();
        if (!ctx.selectedDocId) {
          onFeedback("Click a document zone on the board first.", "danger");
          return;
        }
        sendAction("detective:scan", { documentId: ctx.selectedDocId });
      });
    }
    if (btnArrest) {
      btnArrest.addEventListener("click", () => {
        const ctx = getContext();
        if (!ctx.selectedCharId) {
          onFeedback("Click a character (1–8) to select a suspect first.", "danger");
          return;
        }
        sendAction("detective:arrest", { characterId: ctx.selectedCharId });
      });
    }
    if (btnCheat) {
      btnCheat.addEventListener("click", () => {
        const ctx = getContext();
        if (!ctx.privateState) return;
        sendAction("cheat:toggle", { enabled: !ctx.privateState.cheatEnabled });
      });
    }

    document.querySelectorAll(".btn-zone[data-doc-id]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const ctx = getContext();
        if (!ctx || !ctx.privateState || ctx.privateState.role !== "detective") return;
        const docId = btn.getAttribute("data-doc-id");
        if (docId && onSelect) {
          onSelect(ctx.selectedCharId, docId);
        }
      });
    });
  }

  return { init, findCollectibleDocument };
})();
