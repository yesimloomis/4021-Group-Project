/*
 * Course Lab Adaptation: Gem Rush / sprite.js and bounding_box.js.
 * Adapted for The Double Agent's existing server-authoritative Canvas renderer.
 *
 * Retained from Gem Rush's Sprite design:
 *  - useSheet(), setXY(), setSequence(), setScale(), setShadowScale()
 *  - drawShadow() + drawSprite(), time-based update(), getBoundingBox()
 * Changes: accept shared/preloaded Image objects, use a small rectangle point test
 * from BoundingBox instead of Path2D, and never update gameplay coordinates.
 * This module draws sprites only; it does NOT perform movement or collision rules.
 */
window.CourseSprite = function CourseSprite(ctx, initialX = 0, initialY = 0) {
  let x = initialX;
  let y = initialY;
  let sheet = null;
  let sequence = { x: 0, y: 0, width: 48, height: 64, count: 1, timing: 0, loop: false };
  let frame = 0;
  let scale = 1;
  let shadowScale = { x: 0.75, y: 0.2 };
  let lastUpdate = null;

  const api = {
    useSheet(imageOrPath) {
      // Reuse the images already preloaded by the renderer; never make duplicate requests.
      if (typeof imageOrPath === "string") {
        sheet = new Image();
        sheet.src = imageOrPath;
      } else {
        sheet = imageOrPath;
      }
      return api;
    },
    isReady() {
      return Boolean(sheet && sheet.complete && sheet.naturalWidth > 0);
    },
    setXY(newX, newY) {
      x = newX;
      y = newY;
      return api;
    },
    setSequence(nextSequence) {
      sequence = { ...nextSequence };
      frame = 0;
      lastUpdate = null;
      return api;
    },
    setScale(value) {
      scale = value;
      return api;
    },
    setShadowScale(value) {
      shadowScale = { ...value };
      return api;
    },
    getDisplaySize() {
      return { width: sequence.width * scale, height: sequence.height * scale };
    },
    getBoundingBox() {
      // Based on Gem Rush BoundingBox.isPointInBox(), using plain coordinates
      // (no Path2D allocation in the animation loop).
      const { width, height } = api.getDisplaySize();
      const left = x - width / 2;
      const top = y - height / 2;
      return {
        left, top, right: left + width, bottom: top + height,
        containsPoint(px, py) {
          return px >= left && px <= left + width && py >= top && py <= top + height;
        }
      };
    },
    drawShadow() {
      const size = api.getDisplaySize();
      ctx.save();
      ctx.fillStyle = "#0a0e12";
      ctx.globalAlpha = 0.48;
      ctx.beginPath();
      ctx.ellipse(x, y + size.height / 2,
        (size.width * shadowScale.x) / 2,
        (size.height * shadowScale.y) / 2, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return api;
    },
    drawSprite() {
      if (!api.isReady()) return api;
      const size = api.getDisplaySize();
      ctx.save();
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(sheet,
        sequence.x + frame * sequence.width, sequence.y,
        sequence.width, sequence.height,
        Math.round(x - size.width / 2), Math.round(y - size.height / 2),
        size.width, size.height);
      ctx.restore();
      return api;
    },
    draw() {
      api.drawShadow();
      api.drawSprite();
      return api;
    },
    update(now) {
      if (sequence.count <= 1 || sequence.timing <= 0) return api;
      if (lastUpdate === null) lastUpdate = now;
      const framesElapsed = Math.floor((now - lastUpdate) / sequence.timing);
      if (framesElapsed > 0) {
        frame = sequence.loop
          ? (frame + framesElapsed) % sequence.count
          : Math.min(sequence.count - 1, frame + framesElapsed);
        lastUpdate += framesElapsed * sequence.timing;
      }
      return api;
    }
  };
  return api;
};
