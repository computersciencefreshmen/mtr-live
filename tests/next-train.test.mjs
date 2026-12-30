import assert from "node:assert/strict";
import test from "node:test";
import { registerLibTsHooks } from "./helpers/register-ts.mjs";

registerLibTsHooks();

const { MAX_SOURCE_AGE_MS, getNextTrain, parseHongKongTime } = await import("../lib/next-train.ts");
const nextTrainRoute = await import("../app/api/next-train/route.ts");

const FIXED_NOW = Date.parse("2026-10-11T12:00:30+08:00");

function assertNoStoreHeaders(response) {
  assert.equal(response.headers.get("Cache-Control"), "no-store, max-age=0");
  assert.equal(response.headers.get("CDN-Cache-Control"), "no-store");
  assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Data-Source"), "MTR Corporation / DATA.GOV.HK");
}

function makeResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

test("MAX_SOURCE_AGE_MS matches the 45-second live-data window", () => {
  assert.equal(MAX_SOURCE_AGE_MS, 45_000);
});

test("parseHongKongTime parses UTC+08:00 timestamps and rejects invalid calendar dates", () => {
  assert.equal(parseHongKongTime("2026-10-11 12:00:00"), Date.parse("2026-10-11T12:00:00+08:00"));
  assert.equal(parseHongKongTime("2024-02-29 23:59:59"), Date.parse("2024-02-29T23:59:59+08:00"));

  for (const invalid of [
    null,
    undefined,
    12345,
    "",
    "2026-10-11T12:00:00",
    "2026-10-11 12:00:00Z",
    "2026-02-29 12:00:00",
    "2026-04-31 12:00:00",
    "2026-10-11 24:00:00",
    "2026-10-11 12:60:00",
    "2026-10-11 12:00:60",
    "2026-13-01 12:00:00",
  ]) {
    assert.ok(Number.isNaN(parseHongKongTime(invalid)), String(invalid));
  }
});

test("getNextTrain rejects invalid line/station pairs before calling upstream", async (t) => {
  const fetchMock = t.mock.method(globalThis, "fetch", () => {
    throw new Error("fetch must not be called for invalid station");
  });

  const response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=HKU"));
  assert.equal(fetchMock.mock.callCount(), 0);
  assert.equal(response.status, 400);
  assertNoStoreHeaders(response);
  const body = await response.json();
  assert.equal(body.error.code, "INVALID_STATION");
});

test("getNextTrain canonicalizes whitespace-padded params and attaches freshness metadata", async (t) => {
  t.mock.method(Date, "now", () => FIXED_NOW);
  let requestedUrl = "";
  t.mock.method(globalThis, "fetch", async (url, init) => {
    requestedUrl = String(url);
    assert.equal(init.cache, "no-store");
    assert.equal(init.redirect, "manual");
    return makeResponse({
      status: 1,
      isdelay: "N",
      curr_time: "2026-10-11 12:00:30",
      data: {
        "SIL-OCP": {
          curr_time: "2026-10-11 12:00:20",
          UP: [{ time: "2026-10-11 12:02:00", dest: "SOH", plat: "1", timeType: "A" }],
          DOWN: [],
        },
      },
    });
  });

  const response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=%20sil%20&sta=%20ocp%20"));
  assert.equal(requestedUrl, "https://rt.data.gov.hk/v1/transport/mtr/getSchedule.php?line=SIL&sta=OCP&lang=TC");
  assert.equal(response.status, 200);
  assertNoStoreHeaders(response);
  const body = await response.json();
  assert.equal(body._meta.source_time, "2026-10-11T04:00:20.000Z");
  assert.equal(body._meta.fetched_at, "2026-10-11T04:00:30.000Z");
  assert.equal(body._meta.source_age_ms, 10_000);
  assert.equal(body._meta.request_duration_ms, 0);
});

test("getNextTrain uses station curr_time authoritatively and never falls back on invalid value", async (t) => {
  t.mock.method(Date, "now", () => FIXED_NOW);
  t.mock.method(globalThis, "fetch", async () =>
    makeResponse({
      status: 1,
      curr_time: "2026-10-11 12:00:30",
      data: { "SIL-OCP": { curr_time: "2026-02-29 12:00:30", UP: [] } },
    }),
  );

  const response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  assert.equal(response.status, 502);
  assertNoStoreHeaders(response);
  assert.equal((await response.json()).error.code, "MISSING_SOURCE_TIME");
});

test("getNextTrain enforces stale and future-skew window boundaries", async (t) => {
  t.mock.method(Date, "now", () => FIXED_NOW);
  const cases = [
    { currTime: "2026-10-11 11:59:45", status: 200, age: 45_000 },
    { currTime: "2026-10-11 11:59:44", status: 503, code: "STALE_OFFICIAL_DATA" },
    { currTime: "2026-10-11 12:00:45", status: 200, age: 0 },
    { currTime: "2026-10-11 12:00:46", status: 503, code: "STALE_OFFICIAL_DATA" },
  ];

  for (const item of cases) {
    const fetchMock = t.mock.method(globalThis, "fetch", async () =>
      makeResponse({
        status: 1,
        data: { "SIL-OCP": { curr_time: item.currTime, UP: [] } },
      }),
    );
    const response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
    fetchMock.mock.restore();
    assert.equal(response.status, item.status, item.currTime);
    assertNoStoreHeaders(response);
    const body = await response.json();
    if (item.status === 200) assert.equal(body._meta.source_age_ms, item.age);
    else assert.equal(body.error.code, item.code);
  }
});

test("getNextTrain rejects non-1 status values including coerced arrays", async (t) => {
  for (const badStatus of [0, "0", [1], null, undefined]) {
    const fetchMock = t.mock.method(globalThis, "fetch", async () =>
      makeResponse({ status: badStatus, message: "Service alert" }),
    );
    const response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
    fetchMock.mock.restore();
    assert.equal(response.status, 503, JSON.stringify(badStatus));
    assertNoStoreHeaders(response);
    const body = await response.json();
    assert.equal(body.error.code, "OFFICIAL_SERVICE_ALERT");
  }
});

test("getNextTrain handles HTTP 429, HTTP 500, malformed JSON, and non-array direction lists", async (t) => {
  t.mock.method(Date, "now", () => FIXED_NOW);

  let fetchMock = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 429 }));
  let response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  fetchMock.mock.restore();
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error.code, "RATE_LIMITED");

  fetchMock = t.mock.method(globalThis, "fetch", async () => new Response("", { status: 500 }));
  response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  fetchMock.mock.restore();
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "UPSTREAM_HTTP_ERROR");

  fetchMock = t.mock.method(globalThis, "fetch", async () => makeResponse([]));
  response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  fetchMock.mock.restore();
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "INVALID_RESPONSE");

  fetchMock = t.mock.method(globalThis, "fetch", async () =>
    makeResponse({ status: 1, data: { "SIL-OCP": { curr_time: "2026-10-11 12:00:30", UP: "invalid" } } }),
  );
  response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  fetchMock.mock.restore();
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error.code, "INVALID_RESPONSE");
});

test("getNextTrain maps upstream abort to UPSTREAM_TIMEOUT and network error to UPSTREAM_UNAVAILABLE", async (t) => {
  t.mock.method(console, "error", () => {});

  const errorFetchMock = t.mock.method(globalThis, "fetch", async () => {
    throw new Error("ECONNRESET");
  });
  let response = await getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  errorFetchMock.mock.restore();
  assert.equal(response.status, 502);
  assertNoStoreHeaders(response);
  assert.equal((await response.json()).error.code, "UPSTREAM_UNAVAILABLE");

  t.mock.timers.enable({ apis: ["setTimeout"] });
  let capturedSignal;
  t.mock.method(globalThis, "fetch", (_url, init) => {
    capturedSignal = init.signal;
    return new Promise((_resolve, reject) => {
      init.signal.addEventListener("abort", () => {
        reject(Object.assign(new Error("aborted"), { name: "AbortError" }));
      });
    });
  });

  const pending = getNextTrain(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  t.mock.timers.tick(8_000);
  response = await pending;
  assert.equal(capturedSignal.aborted, true);
  assert.equal(response.status, 502);
  assertNoStoreHeaders(response);
  assert.equal((await response.json()).error.code, "UPSTREAM_TIMEOUT");
});

test("app/api/next-train route exports dynamic uncached nodejs configuration", () => {
  assert.equal(nextTrainRoute.dynamic, "force-dynamic");
  assert.equal(nextTrainRoute.revalidate, 0);
  assert.equal(nextTrainRoute.runtime, "nodejs");
  assert.equal(nextTrainRoute.maxDuration, 15);
  assert.equal(typeof nextTrainRoute.GET, "function");
});

test("app/api/next-train GET delegates cleanly with no-store headers", async (t) => {
  t.mock.method(Date, "now", () => FIXED_NOW);
  const fetchMock = t.mock.method(globalThis, "fetch", async () =>
    makeResponse({
      status: 1,
      isdelay: "N",
      data: {
        "SIL-OCP": {
          curr_time: "2026-10-11 12:00:25",
          UP: [{ time: "2026-10-11 12:02:00", dest: "SOH", plat: "1", timeType: "A" }],
          DOWN: [],
        },
      },
    }),
  );

  const okResponse = await nextTrainRoute.GET(new Request("http://localhost:3000/api/next-train?line=SIL&sta=OCP"));
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(okResponse.status, 200);
  assertNoStoreHeaders(okResponse);
  const okBody = await okResponse.json();
  assert.equal(okBody._meta.source_time, "2026-10-11T04:00:25.000Z");
  assert.equal(okBody._meta.fetched_at, "2026-10-11T04:00:30.000Z");
  assert.equal(okBody._meta.source_age_ms, 5_000);

  const badResponse = await nextTrainRoute.GET(new Request("http://localhost:3000/api/next-train?line=SIL&sta=HKU"));
  assert.equal(fetchMock.mock.callCount(), 1);
  assert.equal(badResponse.status, 400);
  assertNoStoreHeaders(badResponse);
  assert.equal((await badResponse.json()).error.code, "INVALID_STATION");
});
