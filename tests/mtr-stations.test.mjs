import assert from "node:assert/strict";
import test from "node:test";
import { registerLibTsHooks } from "./helpers/register-ts.mjs";

registerLibTsHooks();

const {
  API_STATION_COUNT,
  DEFAULT_STATION_KEY,
  LINE_CODES,
  LINE_LIST,
  LINES,
  STATION_BY_KEY,
  STATION_NAMES,
  STATIONS,
  UNIQUE_STATION_COUNT,
  directionDestinations,
  findStation,
  getStationName,
  isLineCode,
  linesForStation,
  stationToLines,
  stationsForLine,
} = await import("../lib/mtr-stations.ts");

test("registry covers the documented 10 lines, 98 unique stations, and 121 line-station keys", () => {
  assert.equal(LINE_CODES.length, 10);
  assert.equal(LINE_LIST.length, 10);
  assert.equal(UNIQUE_STATION_COUNT, 98);
  assert.equal(API_STATION_COUNT, 121);
  assert.equal(STATIONS.length, 121);
  assert.equal(Object.keys(STATION_BY_KEY).length, 121);
  assert.equal(DEFAULT_STATION_KEY, "SIL-OCP");
});

test("every line has unique station codes and valid UP/DOWN destinations on that line", () => {
  for (const code of LINE_CODES) {
    const line = LINES[code];
    assert.equal(new Set(line.stations).size, line.stations.length, `${code} has duplicate stations`);
    for (const dest of directionDestinations(code, "UP")) {
      assert.ok(line.stations.includes(dest), `${code} UP destination ${dest} missing from line`);
    }
    for (const dest of directionDestinations(code, "DOWN")) {
      assert.ok(line.stations.includes(dest), `${code} DOWN destination ${dest} missing from line`);
    }
    assert.equal(stationsForLine(code).length, line.stations.length);
  }
});

test("isLineCode accepts only supported MTR heavy-rail lines", () => {
  for (const code of LINE_CODES) {
    assert.equal(isLineCode(code), true);
  }
  for (const invalid of ["", "sil", "LRT", "HSR", "UNKNOWN"]) {
    assert.equal(isLineCode(invalid), false, invalid);
  }
});

test("findStation normalizes case/whitespace and rejects cross-line or prototype keys", () => {
  assert.equal(findStation("SIL-OCP")?.nameEn, "Ocean Park");
  assert.equal(findStation(" sil-ocp ")?.key, "SIL-OCP");
  assert.equal(findStation("SIL-HKU"), undefined);
  assert.equal(findStation("AEL-OCP"), undefined);
  assert.equal(findStation(""), undefined);
  assert.equal(findStation("constructor"), undefined);
  assert.equal(findStation("toString"), undefined);
  assert.equal(findStation("__proto__"), undefined);
});

test("getStationName returns bilingual metadata or normalized fallback code", () => {
  assert.deepEqual(getStationName("adm"), STATION_NAMES.ADM);
  assert.deepEqual(getStationName(" ocp "), { nameTc: "海洋公園", nameEn: "Ocean Park" });
  assert.deepEqual(getStationName("xyz"), { nameTc: "XYZ", nameEn: "XYZ" });
  assert.deepEqual(getStationName("toString"), { nameTc: "TOSTRING", nameEn: "TOSTRING" });
});

test("interchange lookups preserve every line sharing a station code", () => {
  assert.deepEqual(linesForStation("ADM"), ["SIL", "ISL", "TWL", "EAL"]);
  assert.deepEqual(linesForStation("OCP"), ["SIL"]);
  assert.deepEqual(stationToLines.CEN, ["ISL", "TWL"]);
  assert.deepEqual(stationToLines.TST, ["TWL"]);
  assert.deepEqual(stationToLines.ETS, ["TML"]);
});
