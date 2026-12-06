const test = require("node:test");
const assert = require("node:assert/strict");

const { formatDMY } = require("./emailService");

test("formatDMY formats ISO date strings as DD/MM/YYYY", () => {
  assert.equal(formatDMY("2026-12-12"), "12/12/2026");
  assert.equal(formatDMY("2026-12-13"), "13/12/2026");
  assert.equal(formatDMY("2026-12-06"), "06/12/2026");
});

test("formatDMY formats Date objects in Malaysia time as DD/MM/YYYY", () => {
  assert.equal(formatDMY(new Date("2026-12-11T16:00:00.000Z")), "12/12/2026");
  assert.equal(formatDMY(new Date("2026-12-12T16:00:00.000Z")), "13/12/2026");
  assert.equal(formatDMY(new Date("2026-12-05T16:00:00.000Z")), "06/12/2026");
});

test("formatDMY preserves existing DD/MM/YYYY strings", () => {
  assert.equal(formatDMY("13/12/2026"), "13/12/2026");
});
