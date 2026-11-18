"use strict";

// Levanta app.js en un puerto efimero con la API stubeada (test/helpers/stub-qqw.js).
// app.js exporta la app antes de que lib.loadSettings monte las rutas, asi que
// se espera a que el errorHandler este en la pila.

const path = require("path");
const http = require("http");

const ROOT = path.join(__dirname, "..", "..");
process.chdir(ROOT); // appLocalsFromCSV lee config/*.csv desde process.cwd()

const FakeQqw = require("./stub-qqw");

let started = null;

function quiet() {
  // La app loguea mucho (redirectToSite, loadSettings, errores esperados). Se silencia
  // salvo QQW_TEST_VERBOSE. Las pruebas que miran los logs reemplazan console.* a mano.
  if (process.env.QQW_TEST_VERBOSE) return;
  for (const m of ["log", "warn", "info", "error"]) console[m] = () => {};
}

async function startApp() {
  if (started) return started;
  started = (async () => {
    quiet();
    const app = require(path.join(ROOT, "app.js"));
    const deadline = Date.now() + 10000;
    while (!(app._router && app._router.stack.some((l) => l.name === "errorHandler"))) {
      if (Date.now() > deadline) throw new Error("app.js no termino de cargar");
      await new Promise((r) => setTimeout(r, 20));
    }
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, "127.0.0.1", r));
    server.unref();
    return { app, server, port: server.address().port, api: FakeQqw };
  })();
  return started;
}

// IPs distintas por proceso y por pedido, asi los contadores del limitador
// (en memoria y en logs/rate-limit-state.json) no se cruzan entre pruebas.
const ipBase = 1 + Math.floor(Math.random() * 200);
let ipSeq = 0;
function freshIp() {
  ipSeq++;
  // Una /24 cada 100 pedidos: el limite de subred es 200 por /24 en 5 min.
  return `10.${ipBase}.${Math.floor(ipSeq / 100) % 250}.${(ipSeq % 100) + 1}`;
}

const BROWSER = {
  "user-agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36",
  "accept-language": "es-MX,es;q=0.9",
};

// Pedido HTTP crudo. headers por defecto: navegador, IP nueva y Host local.
async function request(urlPath, { method = "GET", headers = {}, body, ip } = {}) {
  const { port } = await startApp();
  const h = Object.assign({ host: "localhost", "x-real-ip": ip || freshIp() }, BROWSER, headers);
  for (const k of Object.keys(h)) if (h[k] === undefined) delete h[k];
  let payload;
  if (body !== undefined) {
    payload = typeof body === "string" ? body : JSON.stringify(body);
    if (!h["content-type"]) h["content-type"] = "application/json";
    h["content-length"] = Buffer.byteLength(payload);
  }
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: urlPath, method, headers: h, agent: false }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString("utf8") }));
    });
    req.on("error", reject);
    if (payload !== undefined) req.write(payload);
    req.end();
  });
}

// Corre fn con NODE_ENV fijado y lo restaura. Varias funciones leen NODE_ENV en cada pedido.
async function withEnv(vars, fn) {
  const prev = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    if (vars[k] === undefined) delete process.env[k];
    else process.env[k] = vars[k];
  }
  try {
    return await fn();
  } finally {
    for (const k of Object.keys(prev)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}

module.exports = { startApp, request, withEnv, freshIp, BROWSER, ROOT, api: FakeQqw };
