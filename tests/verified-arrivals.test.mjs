import assert from "node:assert/strict";
import test from "node:test";
import { registerLibTsHooks } from "./helpers/register-ts.mjs";

registerLibTsHooks();

const { getVerifiedTrains } = await import("../lib/verified-arrivals.ts");

const NOW = Date.parse("2026-10-11T12:00:00+08:00");
const train = (time = "2026-10-11 12:01:00", dest = "SOH", plat = "1") => ({ time, dest, plat });

test("rejects non-array containers, non-finite clocks, and invalid limits", () => {
  assert.deepEqual(getVerifiedTrains(null, NOW, "SIL"), []);
  assert.deepEqual(getVerifiedTrains({}, NOW, "SIL"), []);
  assert.deepEqual(getVerifiedTrains([train()], NaN, "SIL"), []);
  assert.deepEqual(getVerifiedTrains([train()], NOW, "SIL", 0), []);
  assert.deepEqual(getVerifiedTrains([train()], NOW, "SIL", Infinity), []);
});

test("enforces millisecond expiration boundaries in Hong Kong time", () => {
  const boundary = train("2026-10-11 12:00:00");
  assert.equal(getVerifiedTrains([boundary], NOW, "SIL")[0].delta, 0);
  assert.deepEqual(getVerifiedTrains([boundary], NOW + 1, "SIL"), []);
  assert.equal(getVerifiedTrains([train("2026-10-11 12:00:01")], NOW + 999, "SIL")[0].delta, 1);
  assert.equal(getVerifiedTrains([train("2026-10-11T12:00:01")], NOW, "SIL")[0].delta, 1_000);
});

test("filters malformed rows before applying the limit and preserves official order", () => {
  const result = getVerifiedTrains([
    null,
    "train",
    [],
    train("2026-10-11 11:59:59"),
    train(undefined, "HKU"),
    train("invalid"),
    { time: "2026-10-11 12:01:00", dest: "SOH" },
    train("2026-10-11 12:01:00", "SOH", "1"),
    train("2026-10-11 12:02:00", "ADM", 2),
    train("2026-10-11 12:03:00", "SOH", "1"),
  ], NOW, "SIL");

  assert.deepEqual(
    result.map(({ dest, plat }) => ({ dest, plat })),
    [{ dest: "SOH", plat: "1" }, { dest: "ADM", plat: "2" }],
  );
});

test("rejects nonexistent calendar dates and invalid clock values while allowing leap day and midnight", () => {
  const january = Date.parse("2026-01-01T00:00:00+08:00");
  for (const invalid of [
    "2026-02-29 12:00:00",
    "2026-04-31 12:00:00",
    "2026-10-11 24:00:00",
    "2026-10-11 12:60:00",
    "2026-10-11 12:00:60",
    "2026-13-01 12:00:00",
  ]) {
    assert.deepEqual(getVerifiedTrains([train(invalid)], january, "SIL"), [], invalid);
  }
  assert.equal(
    getVerifiedTrains([train("2024-02-29 12:00:00")], Date.parse("2024-02-29T11:59:59+08:00"), "SIL")[0].delta,
    1_000,
  );
  assert.equal(
    getVerifiedTrains([train("2026-10-12 00:00:00")], Date.parse("2026-10-11T23:59:59+08:00"), "SIL")[0].delta,
    1_000,
  );
});

test("validates platform numbers and preserves Airport Express shared platforms", () => {
  for (const invalid of [undefined, null, 0, -1, 1.5, NaN, "", "0", "1/0", "1 /3", "—", "platform 1"]) {
    assert.deepEqual(
      getVerifiedTrains([{ time: "2026-10-11 12:01:00", dest: "SOH", plat: invalid }], NOW, "SIL"),
      [],
      String(invalid),
    );
  }
  assert.deepEqual(
    getVerifiedTrains([train(undefined, "HOK", "1/3"), train(undefined, "HOK", "2/4")], NOW, "AEL").map((r) => r.plat),
    ["1/3", "2/4"],
  );
});

test("gives official timeType precedence over legacy timetype without inventing A/D", () => {
  const legacy = getVerifiedTrains([
    { ...train(undefined, "LOW"), timetype: "D", route: "RAC", seq: "1" },
    train(undefined, "LOW"),
    { ...train(undefined, "LOW"), timetype: "UNKNOWN" },
    { ...train(undefined, "LOW"), timetype: "" },
  ], NOW, "EAL", 4);
  assert.deepEqual(legacy.map(({ timetype }) => timetype), ["D", undefined, "UNKNOWN", ""]);
  assert.equal(legacy[0].route, "RAC");
  assert.equal(legacy[0].seq, "1");

  const official = getVerifiedTrains([
    { ...train(undefined, "LOW"), timeType: "A", timetype: "D" },
    { ...train(undefined, "LOW"), timeType: "D", timetype: "A" },
    { ...train(undefined, "LOW"), timeType: "UNKNOWN", timetype: "D" },
    { ...train(undefined, "LOW"), timeType: "", timetype: "D" },
    { ...train(undefined, "LOW"), timeType: null, timetype: "D" },
  ], NOW, "EAL", 5);
  assert.deepEqual(official.map(({ timetype }) => timetype), ["A", "D", "UNKNOWN", "", undefined]);
});
