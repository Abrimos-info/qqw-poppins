"use strict";

// Arranque (bin/www) y manejo de errores (errorHandler en app.js): lo que el
// modulo compartido `server` va a reemplazar. bin/www se corre como proceso hijo
// con test/helpers/stub-qqw.js precargado, asi la API tampoco sale a la red.

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const http = require("http");
const net = require("net");
const { spawn } = require("child_process");
const { request, api } = require("./helpers/app");

const ROOT = path.join(__dirname, "..");
const STUB = path.join(__dirname, "helpers", "stub-qqw.js");

// --- bin/www ---

function startWww(env = {}) {
  const childEnv = Object.assign({}, process.env, { PORT: "0", TEST_REPORT_LISTEN: "1" }, env);
  delete childEnv.HOST;
  if (env.HOST !== undefined) childEnv.HOST = env.HOST;
  const child = spawn(process.execPath, ["--require", STUB, "bin/www"], {
    cwd: ROOT,
    env: childEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  let stderr = "";
  child.stdout.resume();
  const listening = new Promise((resolve, reject) => {
    child.stderr.on("data", (d) => {
      stderr += d;
      const m = /TEST_LISTENING (.*)\n/.exec(stderr);
      if (m) resolve(JSON.parse(m[1]));
    });
    child.on("exit", (code, signal) => reject(Object.assign(new Error("salio antes de escuchar: " + stderr), { code, signal })));
  });
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal, stderr })));
  return { child, listening, exited, stderr: () => stderr };
}

function get(port, p) {
  return new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port, path: p, agent: false, headers: { "user-agent": "Mozilla/5.0 Chrome/120.0", "accept-language": "es" } }, (res) => {
      let body = "";
      res.on("data", (c) => (body += c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body }));
    }).on("error", reject);
  });
}

test("bin/www escucha solo en 127.0.0.1 por defecto, PORT=0 da un puerto libre", async (t) => {
  const w = startWww();
  t.after(() => w.child.kill("SIGKILL"));
  const l = await w.listening;
  assert.equal(l.port, 0);
  assert.equal(l.host, "127.0.0.1");
  assert.equal(l.address.address, "127.0.0.1");
  assert.ok(l.address.port > 0);
});

test("bin/www: HOST cambia la direccion de escucha", async (t) => {
  const w = startWww({ HOST: "0.0.0.0" });
  t.after(() => w.child.kill("SIGKILL"));
  const l = await w.listening;
  assert.equal(l.host, "0.0.0.0");
  assert.equal(l.address.address, "0.0.0.0");
});

test("bin/www: HOST vacio tambien cae en 127.0.0.1", async (t) => {
  const w = startWww({ HOST: "" });
  t.after(() => w.child.kill("SIGKILL"));
  assert.equal((await w.listening).host, "127.0.0.1");
});

test("bin/www: puerto ocupado sale con 1 y 'Port N is already in use'", async () => {
  const blocker = net.createServer();
  await new Promise((r) => blocker.listen(0, "127.0.0.1", r));
  const port = blocker.address().port;
  try {
    const w = startWww({ PORT: String(port) });
    w.listening.catch(() => {});
    const { code } = await w.exited;
    assert.equal(code, 1);
    assert.match(w.stderr(), new RegExp(`Port ${port} is already in use`));
  } finally {
    blocker.close();
  }
});

test("bin/www escucha antes de cargar la configuracion: mientras tanto responde el 404 por defecto de Express", async (t) => {
  // Comportamiento actual, ver bin/www y app.js:331: listen corre enseguida y las rutas
  // se montan cuando lib.loadSettings termina (CSV, version y fuentes de la API).
  // Mientras tanto no hay CSP, ni limitador, ni pagina de error propia: el 404 es de finalhandler.
  const w = startWww({ TEST_QQW_DELAY_MS: "1500" });
  t.after(() => w.child.kill("SIGKILL"));
  const { address } = await w.listening;
  const early = await get(address.port, "/es/sobre-qqw");
  assert.equal(early.status, 404);
  assert.match(early.body, /Cannot GET \/es\/sobre-qqw/);
  assert.equal(early.headers["content-security-policy"], "default-src 'none'");
  // cuando terminan de cargar, la misma URL responde la pagina
  const deadline = Date.now() + 10000;
  let r;
  do {
    await new Promise((res) => setTimeout(res, 100));
    r = await get(address.port, "/es/sobre-qqw");
  } while (r.status === 404 && Date.now() < deadline);
  assert.equal(r.status, 200);
});

test("bin/www no maneja SIGTERM: el proceso muere sin drenar", async () => {
  // Comportamiento actual, ver bin/www: no hay handler de SIGTERM/SIGINT ni server.close()
  const w = startWww();
  await w.listening;
  w.child.kill("SIGTERM");
  const { signal } = await w.exited;
  assert.equal(signal, "SIGTERM");
});

// --- errorHandler (app.js:291) ---

function responder(fn) {
  return (collection, params) => (collection === "sources" ? api.defaultResponder(collection) : fn(collection, params));
}

async function withApi(fn, body) {
  api.setResponder(responder(fn));
  try {
    return await body();
  } finally {
    api.setResponder(null);
  }
}

function captureConsole() {
  const out = { error: [], log: [] };
  const saved = { error: console.error, log: console.log };
  console.error = (...a) => out.error.push(a);
  console.log = (...a) => out.log.push(a);
  out.restore = () => Object.assign(console, saved);
  return out;
}

test("API sin respuesta, 5xx o respuesta no JSON: 503 con Retry-After 30 y no-store", async () => {
  const cases = [
    { error: new Error("connect ECONNREFUSED 127.0.0.1:80"), data: undefined, response: undefined },
    { error: "Bad Gateway", data: null, response: { statusCode: 502 } },
    { error: new Error("JSON parseError: Unexpected token <"), data: null, response: { statusCode: 200 } },
  ];
  for (const c of cases) {
    const r = await withApi(() => c, () => request("/es/empresas/abc"));
    assert.equal(r.status, 503, JSON.stringify(c.response));
    assert.equal(r.headers["retry-after"], "30");
    assert.equal(r.headers["cache-control"], "no-store,no-cache,max-age=0");
    assert.match(r.body, /<title>Error 503 \| QuienEsQuien\.Wiki<\/title>/);
    assert.match(r.body, /El servicio no está disponible en este momento\./);
    // el visitante no ve el error ni el stack
    assert.doesNotMatch(r.body, /API error|ECONNREFUSED|parseError|at .*\.js:\d+/);
  }
});

test("el buscador tambien da 503 si la API falla", async () => {
  const r = await withApi(() => ({ error: "x", response: { statusCode: 504 } }), () => request("/es/buscador?collection=persons"));
  assert.equal(r.status, 503);
  assert.equal(r.headers["retry-after"], "30");
});

test("API 404 o ficha vacia: 404 sin Retry-After; otro 4xx de la API: 500", async () => {
  let r = await withApi(() => ({ error: "nf", response: { statusCode: 404 } }), () => request("/es/empresas/abc"));
  assert.equal(r.status, 404);
  assert.equal(r.headers["retry-after"], undefined);
  r = await withApi(() => ({ error: null, data: { data: [] }, response: { statusCode: 200 } }), () => request("/es/empresas/abc"));
  assert.equal(r.status, 404);
  r = await withApi(() => ({ error: "bad", response: { statusCode: 400 } }), () => request("/es/empresas/abc"));
  assert.equal(r.status, 500);
  assert.equal(r.headers["retry-after"], undefined);
  assert.match(r.body, /Nos vamos a recuperar de esta\./);
});

test("pagina de error en el idioma de la URL", async () => {
  const en = await request("/en/nothing-here");
  assert.equal(en.status, 404);
  assert.match(en.body, /We couldn't find this page\./);
  const es = await request("/es/nada-aca");
  assert.match(es.body, /No encontramos esta página\./);
  // sin idioma en la URL: espanol
  const none = await request("/nada");
  assert.equal(none.status, 404);
  assert.match(none.body, /No encontramos esta página\./);
});

test("logs: 404 no loguea en el errorHandler, 4xx una linea sin stack, 5xx con el error", async () => {
  let c = captureConsole();
  try {
    await request("/es/nada-aca");
    await new Promise((r) => setImmediate(r));
  } finally {
    c.restore();
  }
  assert.equal(c.error.length, 0);
  assert.equal(c.log.filter((l) => l[1] === 404 && l.length > 3).length, 0);

  c = captureConsole();
  try {
    await request("/api/track", { method: "POST", headers: { "content-type": "application/json" }, body: "{roto" });
  } finally {
    c.restore();
  }
  const bad = c.log.find((l) => l[1] === 400 && l[2] === "/api/track");
  assert.ok(bad, JSON.stringify(c.log));
  assert.equal(bad[3], "entity.parse.failed");
  // Comportamiento actual, ver app.js:73 y 296: express.json corre antes del limitador,
  // asi que el body roto llega al errorHandler sin logPrefix (prefijo vacio)
  assert.equal(bad[0], "");

  c = captureConsole();
  try {
    await withApi(() => ({ error: "x", response: { statusCode: 502 } }), () => request("/es/empresas/abc"));
  } finally {
    c.restore();
  }
  const e = c.error.find((l) => l[1] === 503);
  assert.ok(e, "sin console.error del 503");
  assert.equal(e[2], "/es/empresas/abc");
  assert.ok(e[3] instanceof Error);
  assert.match(e[3].message, /^API error 502 in companies: /);
  assert.match(e[0], /^\d{8} \d{2}:\d{2}:\d{2} GET /);
});

test("body JSON roto llega antes que el limitador: 400 aun para bots", async () => {
  // Comportamiento actual, ver app.js:73: express.json y urlencoded estan antes de rateLimitMiddleware
  const r = await request("/api/track", {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "SemrushBot/7" },
    body: "{roto",
  });
  assert.equal(r.status, 400);
});

test("no hay /health", async () => {
  const r = await request("/health");
  assert.equal(r.status, 404);
});
