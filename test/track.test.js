"use strict";

// POST /api/track (lib/track.js): chequeo de Origin contra los hosts del sitio,
// validacion del evento y reenvio a PiTrack sin esperar la respuesta.
// fetch se reemplaza por un doble: nunca sale a la red.

process.env.SITE_EXTRA_HOSTS = "beta.qqw.test";

const test = require("node:test");
const assert = require("node:assert/strict");
const { request, withEnv } = require("./helpers/app");

const MAIN_ORIGIN = "https://quienesquienwiki.sociedad.info";
const PITRACK = "http://127.0.0.1:8102";

const realFetch = global.fetch;
let fetchCalls = [];
let fetchImpl = () => Promise.resolve({ ok: true, status: 200 });

test.beforeEach(() => {
  fetchCalls = [];
  fetchImpl = () => Promise.resolve({ ok: true, status: 200 });
  global.fetch = (url, opts) => {
    fetchCalls.push({ url, opts });
    return fetchImpl(url, opts);
  };
});
test.afterEach(() => {
  global.fetch = realFetch;
});

function track(body, { origin = MAIN_ORIGIN, headers = {}, ...rest } = {}) {
  return request("/api/track", { method: "POST", body, headers: Object.assign({ origin }, headers), ...rest });
}

const tick = () => new Promise((r) => setImmediate(r));

test("reenvia el evento a PITRACK_URL/track con Origin, sourceid fijo y timeout", async () => {
  await withEnv({ PITRACK_URL: PITRACK + "//" }, async () => {
    const r = await track({ event: "pageview", path: "/es/inicio", sourceid: "otro" });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.body), { success: true });
  });
  assert.equal(fetchCalls.length, 1);
  const { url, opts } = fetchCalls[0];
  assert.equal(url, PITRACK + "/track"); // barras finales recortadas
  assert.equal(opts.method, "POST");
  assert.deepEqual(opts.headers, { "Content-Type": "application/json", Origin: MAIN_ORIGIN });
  assert.deepEqual(JSON.parse(opts.body), { event: "pageview", path: "/es/inicio", sourceid: "qqw-poppins" });
  assert.ok(opts.signal instanceof AbortSignal);
});

test("Origin aceptados: los cuatro hosts y SITE_EXTRA_HOSTS, solo https", async () => {
  await withEnv({ PITRACK_URL: PITRACK, NODE_ENV: "production" }, async () => {
    for (const o of [
      MAIN_ORIGIN,
      "https://todosloscontratos.sociedad.info",
      "https://mujeresenlabolsa.sociedad.info",
      "https://saluddineroycorrupcion.sociedad.info",
      "https://beta.qqw.test",
    ]) {
      const r = await track({ event: "x" }, { origin: o });
      assert.equal(r.status, 200, o);
    }
    for (const o of ["http://quienesquienwiki.sociedad.info", "https://evil.example", "https://quienesquienwiki.sociedad.info:443", "null", "http://localhost:3001"]) {
      const r = await track({ event: "x" }, { origin: o });
      assert.equal(r.status, 403, o);
      assert.deepEqual(JSON.parse(r.body), { success: false });
    }
  });
});

test("sin Origin: 403", async () => {
  const r = await track({ event: "x" }, { headers: { origin: undefined } });
  assert.equal(r.status, 403);
  assert.deepEqual(JSON.parse(r.body), { success: false });
  assert.equal(fetchCalls.length, 0);
});

test("fuera de produccion acepta http://localhost y http://127.0.0.1 con cualquier puerto", async () => {
  await withEnv({ NODE_ENV: "development", PITRACK_URL: PITRACK }, async () => {
    for (const o of ["http://localhost", "http://localhost:3001", "http://127.0.0.1:8080"]) {
      assert.equal((await track({ event: "x" }, { origin: o })).status, 200, o);
    }
    assert.equal((await track({ event: "x" }, { origin: "https://localhost" })).status, 403);
  });
});

test("evento invalido: 400", async () => {
  for (const body of [[{ event: "x" }], { foo: 1 }, { event: 5 }]) {
    const r = await track(body);
    assert.equal(r.status, 400, JSON.stringify(body));
    assert.deepEqual(JSON.parse(r.body), { success: false, error: "Invalid event" });
  }
  // JSON que no es objeto ni array, o JSON roto: lo corta express.json con 400 y pagina de error HTML
  for (const raw of ["null", "{roto"]) {
    const j = await track(raw);
    assert.equal(j.status, 400, raw);
    assert.match(j.headers["content-type"], /^text\/html/);
  }
  // Sin content-type JSON el body queda vacio: 400
  const t = await track("event=x", { headers: { "content-type": "text/plain" } });
  assert.equal(t.status, 400);
  assert.equal(fetchCalls.length, 0);
});

test("evento por formulario (urlencoded) tambien se acepta", async () => {
  await withEnv({ PITRACK_URL: PITRACK }, async () => {
    const r = await track("event=click&x=1", { headers: { "content-type": "application/x-www-form-urlencoded" } });
    assert.equal(r.status, 200);
  });
  assert.deepEqual(JSON.parse(fetchCalls[0].opts.body), { event: "click", x: "1", sourceid: "qqw-poppins" });
});

test("mas de 3000 bytes con sourceid: 413", async () => {
  await withEnv({ PITRACK_URL: PITRACK }, async () => {
    // {"event":"x","p":"..."} + ,"sourceid":"qqw-poppins"
    const base = JSON.stringify({ event: "x", p: "", sourceid: "qqw-poppins" }).length;
    const ok = await track({ event: "x", p: "a".repeat(3000 - base) });
    assert.equal(ok.status, 200);
    const big = await track({ event: "x", p: "a".repeat(3001 - base) });
    assert.equal(big.status, 413);
    assert.deepEqual(JSON.parse(big.body), { success: false });
  });
  assert.equal(fetchCalls.length, 1);
});

test("sin PITRACK_URL: 200 con tracking_disabled y sin reenvio", async () => {
  await withEnv({ PITRACK_URL: "" }, async () => {
    const r = await track({ event: "x" });
    assert.equal(r.status, 200);
    assert.deepEqual(JSON.parse(r.body), { success: false, reason: "tracking_disabled" });
  });
  assert.equal(fetchCalls.length, 0);
});

test("PiTrack caido o con error: igual responde success y loguea", async () => {
  const errors = [];
  const realError = console.error;
  console.error = (...a) => errors.push(a.slice(1).join(" "));
  try {
    await withEnv({ PITRACK_URL: PITRACK }, async () => {
      fetchImpl = () => Promise.reject(new Error("ECONNREFUSED"));
      assert.deepEqual(JSON.parse((await track({ event: "x" })).body), { success: true });
      await tick();
      fetchImpl = () => Promise.resolve({ ok: false, status: 502 });
      assert.deepEqual(JSON.parse((await track({ event: "x" })).body), { success: true });
      await tick();
    });
  } finally {
    console.error = realError;
  }
  assert.ok(errors.includes("track: PiTrack fallo ECONNREFUSED"), JSON.stringify(errors));
  assert.ok(errors.includes("track: PiTrack respondio 502"), JSON.stringify(errors));
});

test("la respuesta no espera a PiTrack", async () => {
  await withEnv({ PITRACK_URL: PITRACK }, async () => {
    fetchImpl = () => new Promise(() => {}); // nunca resuelve
    const r = await track({ event: "x" });
    assert.equal(r.status, 200);
  });
});

test("bots y crawlers: 403 Forbidden del limitador, antes de track", async () => {
  await withEnv({ PITRACK_URL: PITRACK }, async () => {
    for (const ua of ["Googlebot/2.1", "SemrushBot", "facebookexternalhit/1.1"]) {
      const r = await track({ event: "x" }, { headers: { "user-agent": ua } });
      assert.equal(r.status, 403, ua);
      assert.equal(r.body, "Forbidden");
    }
    // sin Accept-Language tambien cuenta como bot
    const r = await track({ event: "x" }, { headers: { "accept-language": undefined } });
    assert.equal(r.status, 403);
  });
  assert.equal(fetchCalls.length, 0);
});

test("solo POST: GET /api/track es 404", async () => {
  const r = await request("/api/track");
  assert.equal(r.status, 404);
});
