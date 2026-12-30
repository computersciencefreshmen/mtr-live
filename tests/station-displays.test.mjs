import assert from "node:assert/strict";
import test from "node:test";
import { registerLibTsHooks } from "./helpers/register-ts.mjs";

registerLibTsHooks();

const { getDisplayGroups } = await import("../lib/station-displays.ts");

test("all four Admiralty entries return the two official platform groups", () => {
  for (const key of ["TWL-ADM", "ISL-ADM", "SIL-ADM", "EAL-ADM"]) {
    const groups = getDisplayGroups(key);
    assert.equal(groups.length, 2, key);
    assert.equal(groups[0].id, "ADM-platforms-1-4");
    assert.deepEqual(groups[0].stations.map((s) => s.key), ["TWL-ADM", "ISL-ADM"]);
    assert.equal(groups[1].id, "ADM-platforms-5-8");
    assert.deepEqual(groups[1].stations.map((s) => s.key), ["SIL-ADM", "EAL-ADM"]);
  }
});

test("standard interchanges group all lines sharing the exact station code", () => {
  const groups = getDisplayGroups("TWL-CEN");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, "CEN-all-lines");
  assert.deepEqual(groups[0].stations.map((s) => s.key), ["ISL-CEN", "TWL-CEN"]);
  assert.equal(groups[0].descriptionEn, "Live train information for all lines at this interchange");
});

test("walking-connection stations TST and ETS are never merged", () => {
  const tst = getDisplayGroups("TWL-TST");
  assert.equal(tst.length, 1);
  assert.deepEqual(tst[0].stations.map((s) => s.key), ["TWL-TST"]);

  const ets = getDisplayGroups("TML-ETS");
  assert.equal(ets.length, 1);
  assert.deepEqual(ets[0].stations.map((s) => s.key), ["TML-ETS"]);
});

test("single-line station returns one group with single-line copy", () => {
  const groups = getDisplayGroups("SIL-OCP");
  assert.equal(groups.length, 1);
  assert.equal(groups[0].id, "OCP-all-lines");
  assert.deepEqual(groups[0].stations.map((s) => s.key), ["SIL-OCP"]);
  assert.equal(groups[0].descriptionEn, "Official live train information");
});

test("unknown station key returns an empty group list", () => {
  assert.deepEqual(getDisplayGroups("SIL-HKU"), []);
  assert.deepEqual(getDisplayGroups(""), []);
});
