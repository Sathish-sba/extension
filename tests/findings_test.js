const test = require('node:test');
const assert = require('node:assert/strict');

// Extracted helper functions from your code for testing
function clampMargin(rect, margin, canvasWidth, canvasHeight) {
  let finalX = rect.x - margin;
  let finalY = rect.y - margin;
  let finalW = rect.w + (margin * 2);
  let finalH = rect.h + (margin * 2);

  if (finalX < 0) { finalW += finalX; finalX = 0; }
  if (finalY < 0) { finalH += finalY; finalY = 0; }
  if (finalX + finalW > canvasWidth) finalW = canvasWidth - finalX;
  if (finalY + finalH > canvasHeight) finalH = canvasHeight - finalY;

  return { x: finalX, y: finalY, w: finalW, h: finalH };
}

test("AC2: Margin is clamped to image edges", () => {
  // Box drawn at 0,0 (top left corner)
  const rect = { x: 0, y: 0, w: 100, h: 100 };
  const margin = 10;
  const canvasSize = { w: 500, h: 500 };

  // It should expand to 110x110, but clamped to x=0, y=0
  const clamped = clampMargin(rect, margin, canvasSize.w, canvasSize.h);
  assert.equal(clamped.x, 0);
  assert.equal(clamped.y, 0);
  assert.equal(clamped.w, 110); // 100 width + 10 right margin (left margin is clamped)
  assert.equal(clamped.h, 110);
});

test("AC7: Idempotency key is deterministic", () => {
  const generateKey = (url, pattern, label) => {
    const cleanUrl = url.replace(/\/$/, "");
    return `${cleanUrl}|${pattern}|${label}`;
  };

  const key1 = generateKey("https://site.com/page/", "nagging", "Banner");
  const key2 = generateKey("https://site.com/page", "nagging", "Banner");
  
  assert.equal(key1, key2, "Trailing slash should not change the key");
  assert.equal(key1, "https://site.com/page|nagging|Banner");
});

test("AC10: Unsupported pages are blocked", () => {
  const isUnsupported = (url) => {
    return !url.startsWith('http://') && !url.startsWith('https://');
  };

  assert.equal(isUnsupported("chrome://extensions"), true);
  assert.equal(isUnsupported("https://www.google.com"), false);
  assert.equal(isUnsupported("file:///C:/test.html"), true);
});