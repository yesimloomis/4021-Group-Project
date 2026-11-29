/* 2D Victorian Noir Canvas Renderer (10x8 grid, 56x56 logical tiles) */
window.GameRenderer = (function () {
  const COLS = 10;
  const ROWS = 8;
  const TILE = 56;
  const WIDTH = COLS * TILE;   // 560
  const HEIGHT = ROWS * TILE;  // 448

  const COLORS = {
    navy: "#14232B",
    walnut: "#5B3A28",
    brass: "#D4A94B",
    ivory: "#E8DCBE",
    teal: "#77B9B3",
    mutedTeal: "#2F6660",
    burgundy: "#7A1F2E",
    danger: "#D67878"
  };

  let canvas = null;
  let ctx = null;
  let map = null;
  let publicState = null;
  let privateState = null;
  let selectedCharId = null;
  let selectedDocId = null;
  let showGridOverlay = false;

  const visualPos = {};
  const hitBoxes = {}; // From Gem Rush BoundingBox; updated from actual sprite draw positions.
  const characterSprites = {};
  let documentSprite = null;
  let effects = [];
  let rafId = null;

  // Preloaded visual assets
  const assets = {
    background: null,
    characters: {},
    document: null,
    exitLocked: null,
    exitUnlocked: null
  };

  function loadImage(src) {
    const img = new Image();
    img.src = src;
    return img;
  }

  function preloadAssets() {
    assets.background = loadImage("assets/background/mansion-study.webp");
    assets.document = loadImage("assets/objects/document.png");
    assets.exitLocked = loadImage("assets/objects/exit-locked.png");
    assets.exitUnlocked = loadImage("assets/objects/exit-unlocked.png");
    // Gem Rush Sprite module adapted to reuse images, draw shadows and support
    // pixel-correct hit boxes. Positions still come only from server state.
    for (let i = 1; i <= 8; i++) {
      assets.characters[i] = loadImage(`assets/characters/character-${i}.png`);
      characterSprites[i] = window.CourseSprite(ctx)
        .useSheet(assets.characters[i])
        .setSequence({ x: 0, y: 0, width: 48, height: 64, count: 1, timing: 0, loop: false })
        .setScale(34 / 48)
        .setShadowScale({ x: 0.75, y: 0.24 });
    }
    documentSprite = window.CourseSprite(ctx)
      .useSheet(assets.document)
      .setSequence({ x: 0, y: 0, width: 48, height: 48, count: 1, timing: 0, loop: false })
      .setScale(32 / 48);
  }

  function isLoaded(img) {
    return Boolean(img && img.complete && img.naturalWidth > 0);
  }

  function init(canvasEl) {
    canvas = canvasEl;
    canvas.width = WIDTH;
    canvas.height = HEIGHT;
    ctx = canvas.getContext("2d");
    preloadAssets();
    if (!rafId) {
      rafId = requestAnimationFrame(loop);
    }
  }

  function setMap(grid) {
    map = grid;
  }

  function setState(pub, priv) {
    publicState = pub;
    privateState = priv;
    if (pub && Array.isArray(pub.characters)) {
      pub.characters.forEach((c) => {
        if (!visualPos[c.id]) {
          visualPos[c.id] = { x: c.position.x, y: c.position.y };
        }
      });
    }
  }

  function setSelection(charId, docId) {
    selectedCharId = charId;
    selectedDocId = docId;
  }

  function toggleGridOverlay(force) {
    showGridOverlay = typeof force === "boolean" ? force : !showGridOverlay;
    return showGridOverlay;
  }

  function addEffect(effect) {
    const now = performance.now();
    const duration =
      effect.durationMs ||
      (effect.type === "scan"
        ? 1800
        : effect.type === "arrest"
        ? 950
        : effect.type === "blend"
        ? 900
        : 800);
    effects.push({
      ...effect,
      startedAt: now,
      duration
    });
  }

  function reset() {
    map = null;
    publicState = null;
    privateState = null;
    selectedCharId = null;
    selectedDocId = null;
    effects = [];
    Object.keys(visualPos).forEach((k) => delete visualPos[k]);
    Object.keys(hitBoxes).forEach((k) => delete hitBoxes[k]);
  }

  function screenToCanvas(clientX, clientY) {
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = ((clientX - rect.left) * WIDTH) / rect.width;
    const y = ((clientY - rect.top) * HEIGHT) / rect.height;
    if (x < 0 || x > WIDTH || y < 0 || y > HEIGHT) return null;
    return { x, y };
  }

  function screenToTile(clientX, clientY) {
    const pt = screenToCanvas(clientX, clientY);
    if (!pt) return null;
    const x = Math.floor(pt.x / TILE);
    const y = Math.floor(pt.y / TILE);
    if (x < 0 || x >= COLS || y < 0 || y >= ROWS) return null;
    return { x, y };
  }

  function getCharacterAtCanvasPoint(cx, cy) {
    if (!publicState || !Array.isArray(publicState.characters)) return null;
    let closest = null;
    let bestDistSq = Infinity;

    publicState.characters.forEach((c) => {
      // Gem Rush BoundingBox adaptation: click the *rendered sprite*, including
      // its head/clothing, instead of guessing a radius at the tile center.
      const box = hitBoxes[c.id];
      if (!box || !box.containsPoint(cx, cy)) return;
      const midX = (box.left + box.right) / 2;
      const midY = (box.top + box.bottom) / 2;
      const distanceSq = (cx - midX) ** 2 + (cy - midY) ** 2;
      if (distanceSq < bestDistSq) {
        closest = c;
        bestDistSq = distanceSq;
      }
    });
    return closest;
  }

  function getCharacterAtTile(tx, ty) {
    if (!publicState) return null;
    return (
      publicState.characters.find(
        (c) => c.position.x === tx && c.position.y === ty
      ) || null
    );
  }

  function getDocumentAtTile(tx, ty) {
    if (!publicState) return null;
    return (
      publicState.documents.find(
        (d) => d.position.x === tx && d.position.y === ty
      ) || null
    );
  }

  function charNumber(id) {
    const match = String(id).match(/\d+/);
    return match ? parseInt(match[0], 10) : 1;
  }

  // Layer 1: Mansion background + subtle ambient candlelight flicker
  function drawBackground(now) {
    if (isLoaded(assets.background)) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(assets.background, 0, 0, WIDTH, HEIGHT);
    } else {
      ctx.fillStyle = COLORS.walnut;
      ctx.fillRect(0, 0, WIDTH, HEIGHT);
    }

    // Subtle fireplace & central candelabra warm flicker
    const flicker = 0.08 + 0.04 * Math.sin(now * 0.009) + 0.02 * Math.sin(now * 0.023);
    ctx.save();
    const fireGrad = ctx.createRadialGradient(WIDTH / 2, 10, 4, WIDTH / 2, 16, 86);
    fireGrad.addColorStop(0, `rgba(255, 178, 72, ${flicker * 1.4})`);
    fireGrad.addColorStop(1, "rgba(255, 178, 72, 0)");
    ctx.fillStyle = fireGrad;
    ctx.fillRect(WIDTH / 2 - 90, 0, 180, 100);

    const candleX = 4 * TILE + TILE / 2;
    const candleY = 4 * TILE + TILE / 2;
    const candleGrad = ctx.createRadialGradient(candleX, candleY, 2, candleX, candleY, 54);
    candleGrad.addColorStop(0, `rgba(255, 198, 104, ${flicker * 1.2})`);
    candleGrad.addColorStop(1, "rgba(255, 198, 104, 0)");
    ctx.fillStyle = candleGrad;
    ctx.fillRect(candleX - 56, candleY - 56, 112, 112);
    ctx.restore();
  }

  // Layer 2: Exit door & Ground-level document sprites / evidence markers
  function drawExit(now) {
    if (!publicState || !publicState.exit) return;
    const { position, unlocked } = publicState.exit;
    const px = position.x * TILE;
    const py = position.y * TILE;

    ctx.save();
    const sprite = unlocked ? assets.exitUnlocked : assets.exitLocked;
    if (unlocked) {
      const pulse = 0.25 + 0.15 * Math.sin(now * 0.006);
      ctx.fillStyle = `rgba(119, 185, 179, ${pulse})`;
      ctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
    }

    if (isLoaded(sprite)) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sprite, px + 4, py + 4, TILE - 8, TILE - 8);
    } else {
      ctx.fillStyle = unlocked ? COLORS.mutedTeal : "#3A241C";
      ctx.fillRect(px + 6, py + 6, TILE - 12, TILE - 12);
    }

    // Small crisp EXIT label plate
    ctx.fillStyle = "rgba(20, 35, 43, 0.85)";
    ctx.fillRect(px + 11, py - 1, 34, 11);
    ctx.strokeStyle = unlocked ? COLORS.teal : COLORS.brass;
    ctx.lineWidth = 1;
    ctx.strokeRect(px + 11, py - 1, 34, 11);
    ctx.fillStyle = unlocked ? COLORS.teal : COLORS.ivory;
    ctx.font = "700 8px ui-monospace, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(unlocked ? "EXIT" : "LOCK", px + TILE / 2, py + 4.5);
    ctx.restore();
  }

  function drawDocuments(now) {
    if (!publicState || !Array.isArray(publicState.documents)) return;
    publicState.documents.forEach((doc) => {
      const px = doc.position.x * TILE;
      const py = doc.position.y * TILE;
      const cx = px + TILE / 2;
      const cy = py + TILE / 2;
      const isSelected = selectedDocId === doc.id;

      ctx.save();
      if (isSelected) {
        ctx.strokeStyle = COLORS.teal;
        ctx.lineWidth = 2;
        ctx.setLineDash([5, 3]);
        ctx.strokeRect(px + 4, py + 4, TILE - 8, TILE - 8);
        ctx.setLineDash([]);
      }

      if (!doc.collected) {
        // Subtle gold glow
        const glowAlpha = 0.22 + 0.12 * Math.sin(now * 0.005);
        const grad = ctx.createRadialGradient(cx, cy, 4, cx, cy, 24);
        grad.addColorStop(0, `rgba(212, 169, 75, ${glowAlpha})`);
        grad.addColorStop(1, "rgba(212, 169, 75, 0)");
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(cx, cy, 24, 0, Math.PI * 2);
        ctx.fill();

        const pulse = 1 + 0.07 * Math.sin(now * 0.005);
        ctx.translate(cx, cy);

        if (documentSprite && documentSprite.isReady()) {
          // Gem Rush Gem/Sprite pattern: update the scale of a reusable
          // collectible sprite while the renderer handles the ambient pulse.
          documentSprite.setXY(0, 0).setScale((32 / 48) * pulse).drawSprite();
        } else {
          ctx.fillStyle = COLORS.brass;
          ctx.fillRect(-10, -12, 20, 24);
        }
      } else {
        // Faint evidence marker so Detective can still select & scan
        ctx.strokeStyle = "rgba(212, 169, 75, 0.42)";
        ctx.lineWidth = 1.4;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.arc(cx, cy, 12, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = "rgba(232, 220, 190, 0.55)";
        ctx.font = "700 8px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText("DOC", cx, cy);
      }
      ctx.restore();
    });
  }

  function getActiveScannedCharIds(now) {
    const set = new Set();
    effects.forEach((ef) => {
      if (ef.type === "scan" && now - ef.startedAt < ef.duration) {
        (ef.affectedCharacterIds || []).forEach((id) => set.add(id));
      }
    });
    return set;
  }

  // Layers 3, 4, 5: Shadows -> Character Sprites -> Selection Rings & Badges
  function drawCharacters(now) {
    if (!publicState || !Array.isArray(publicState.characters)) return;
    const scannedSet = getActiveScannedCharIds(now);
    const isSpy = privateState && privateState.role === "spy";
    const isDet = privateState && privateState.role === "detective";
    const ownCharId = isSpy ? privateState.controlledCharacterId : null;
    const revealedSpyId =
      isDet && privateState.cheatEnabled
        ? privateState.revealedSpyCharacterId
        : null;

    // Sort slightly by y so lower characters naturally overlap higher ones
    const sorted = publicState.characters.slice().sort((a, b) => {
      const ya = (visualPos[a.id] || a.position).y;
      const yb = (visualPos[b.id] || b.position).y;
      return ya - yb;
    });

    sorted.forEach((c) => {
      const vp = visualPos[c.id] || { x: c.position.x, y: c.position.y };
      const dx = c.position.x - vp.x;
      const dy = c.position.y - vp.y;
      vp.x += dx * 0.24;
      vp.y += dy * 0.24;
      visualPos[c.id] = vp;

      const moving = Math.abs(dx) + Math.abs(dy) > 0.02;
      const num = charNumber(c.id);
      const bob = moving
        ? Math.abs(Math.sin(now * 0.018 + num)) * -3
        : Math.sin(now * 0.004 + num) * 1.1;

      const cx = vp.x * TILE + TILE / 2;
      const footY = vp.y * TILE + TILE - 7;

      ctx.save();

      // Layer 3: Ground-level selection & status rings beneath feet;
      // CourseSprite draws the ground shadow together with the actual sprite.
      if (ownCharId === c.id) {
        const ringPulse = 15 + 1.5 * Math.sin(now * 0.006);
        ctx.strokeStyle = COLORS.teal;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(cx, footY, ringPulse, ringPulse * 0.45, 0, 0, Math.PI * 2);
        ctx.stroke();

        // Subtle Blend In active aura (Spy screen only)
        if (privateState.blendRemainingMs > 0) {
          ctx.strokeStyle = "rgba(212, 169, 75, 0.75)";
          ctx.setLineDash([4, 3]);
          ctx.beginPath();
          ctx.ellipse(cx, footY, ringPulse + 4, (ringPulse + 4) * 0.45, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }

      if (selectedCharId === c.id) {
        const selPulse = 16 + 1.5 * Math.sin(now * 0.008);
        ctx.strokeStyle = COLORS.ivory;
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.ellipse(cx, footY, selPulse, selPulse * 0.46, 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      if (scannedSet.has(c.id)) {
        ctx.strokeStyle = COLORS.teal;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.ellipse(cx, footY, 19, 9, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      if (revealedSpyId === c.id) {
        ctx.strokeStyle = COLORS.danger;
        ctx.lineWidth = 2.5;
        ctx.setLineDash([4, 2]);
        ctx.beginPath();
        ctx.ellipse(cx, footY, 19, 9, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Layer 4: Actual Gem Rush-adapted Sprite with shadow and hit box.
      const sprite = characterSprites[num];
      const sh = 64 * (34 / 48);
      const spriteCenterY = footY - sh / 2 + 4 + bob;
      if (sprite) {
        sprite.setXY(cx, spriteCenterY).update(now);
        hitBoxes[c.id] = sprite.getBoundingBox();
        sprite.draw();
      } else {
        ctx.fillStyle = COLORS.ivory;
        ctx.beginPath();
        ctx.arc(cx, footY - 18 + bob, 14, 0, Math.PI * 2);
        ctx.fill();
      }

      // Layer 5: Crisp numbered badge (1-8) above head
      const badgeY = Math.round(spriteCenterY - sh / 2) - 7;
      ctx.fillStyle = "rgba(20, 35, 43, 0.88)";
      ctx.fillRect(cx - 8, badgeY - 6, 16, 12);
      ctx.strokeStyle =
        selectedCharId === c.id
          ? COLORS.ivory
          : ownCharId === c.id
          ? COLORS.teal
          : COLORS.brass;
      ctx.lineWidth = 1;
      ctx.strokeRect(cx - 8, badgeY - 6, 16, 12);
      ctx.fillStyle = COLORS.ivory;
      ctx.font = "700 9px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(String(num), cx, badgeY + 0.5);

      // Non-color-only SCAN / SPY tags
      if (scannedSet.has(c.id)) {
        ctx.fillStyle = COLORS.navy;
        ctx.fillRect(cx - 16, badgeY - 18, 32, 10);
        ctx.fillStyle = COLORS.teal;
        ctx.font = "700 8px ui-monospace, monospace";
        ctx.fillText("SCAN", cx, badgeY - 12.5);
      }
      if (revealedSpyId === c.id) {
        ctx.fillStyle = COLORS.danger;
        ctx.fillRect(cx - 13, footY + 3, 26, 10);
        ctx.fillStyle = COLORS.navy;
        ctx.font = "700 8px ui-monospace, monospace";
        ctx.fillText("SPY", cx, footY + 8.5);
      }

      ctx.restore();
    });
  }

  // Optional Developer Grid Overlay (toggle with G or ?grid=1)
  function drawGridOverlay() {
    if (!showGridOverlay) return;
    ctx.save();
    for (let y = 0; y < ROWS; y++) {
      for (let x = 0; x < COLS; x++) {
        const px = x * TILE;
        const py = y * TILE;
        const isWall = map && map[y] && map[y][x] === 1;
        if (isWall) {
          ctx.fillStyle = "rgba(214, 120, 120, 0.25)";
          ctx.fillRect(px, py, TILE, TILE);
        }
        ctx.strokeStyle = "rgba(232, 220, 190, 0.35)";
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
        ctx.fillStyle = "rgba(232, 220, 190, 0.7)";
        ctx.font = "9px ui-monospace, monospace";
        ctx.fillText(`${x},${y}`, px + 4, py + 11);
      }
    }
    ctx.restore();
  }

  // Layer 7: Temporary Visual Effects
  function drawEffects(now) {
    effects = effects.filter((ef) => now - ef.startedAt < ef.duration);

    effects.forEach((ef) => {
      const progress = Math.min(1, (now - ef.startedAt) / ef.duration);
      ctx.save();

      if (ef.type === "document_collected" && ef.position) {
        const cx = ef.position.x * TILE + TILE / 2;
        const cy = ef.position.y * TILE + TILE / 2;
        // Brief gold flash ring
        ctx.strokeStyle = `rgba(212, 169, 75, ${1 - progress})`;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.arc(cx, cy, 10 + progress * 34, 0, Math.PI * 2);
        ctx.stroke();

        // Small gold sparkle particles
        for (let i = 0; i < 6; i++) {
          const angle = (Math.PI * 2 * i) / 6 + progress * 0.8;
          const dist = 8 + progress * 26;
          const sx = cx + Math.cos(angle) * dist;
          const sy = cy + Math.sin(angle) * dist;
          ctx.fillStyle = `rgba(232, 220, 190, ${1 - progress})`;
          ctx.fillRect(sx - 1.5, sy - 1.5, 3, 3);
        }
      } else if (ef.type === "scan" && ef.position) {
        const cx = ef.position.x * TILE + TILE / 2;
        const cy = ef.position.y * TILE + TILE / 2;
        const maxR = TILE * 2.5;
        const r = 12 + progress * maxR;
        ctx.strokeStyle = `rgba(119, 185, 179, ${0.9 * (1 - progress)})`;
        ctx.fillStyle = `rgba(47, 102, 96, ${0.22 * (1 - progress)})`;
        ctx.lineWidth = 2.5;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();
      } else if (ef.type === "arrest" && ef.characterId) {
        const vp = visualPos[ef.characterId];
        if (vp) {
          const cx = vp.x * TILE + TILE / 2;
          const cy = vp.y * TILE + TILE / 2;
          const color = ef.correct ? "119, 185, 179" : "214, 120, 120";
          ctx.strokeStyle = `rgba(${color}, ${1 - progress})`;
          ctx.fillStyle = `rgba(${color}, ${0.22 * (1 - progress)})`;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(cx, cy, 16 + progress * 28, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }
      } else if (ef.type === "blend" && ef.characterId) {
        const vp = visualPos[ef.characterId];
        if (vp) {
          const cx = vp.x * TILE + TILE / 2;
          const cy = vp.y * TILE + TILE / 2;
          ctx.strokeStyle = `rgba(212, 169, 75, ${0.9 * (1 - progress)})`;
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.arc(cx, cy, 14 + progress * 24, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      ctx.restore();
    });
  }

  function loop(now) {
    if (ctx) {
      ctx.clearRect(0, 0, WIDTH, HEIGHT);
      drawBackground(now);
      drawExit(now);
      drawDocuments(now);
      drawCharacters(now);
      drawGridOverlay();
      drawEffects(now);
    }
    rafId = requestAnimationFrame(loop);
  }

  return {
    init,
    setMap,
    setState,
    setSelection,
    toggleGridOverlay,
    addEffect,
    reset,
    screenToCanvas,
    screenToTile,
    getCharacterAtCanvasPoint,
    getCharacterAtTile,
    getDocumentAtTile
  };
})();
