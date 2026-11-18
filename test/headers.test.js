"use strict";

// Encabezados de seguridad tal como los pone app.js hoy: solo la CSP, armada a
// mano desde config/csp.json (sin helmet). El modulo compartido `headers` suma
// Report-Only, COOP y HSTS; X-Content-Type-Options, X-Frame-Options y
// Referrer-Policy los manda nginx.

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { request, ROOT } = require("./helpers/app");

const cspConfig = JSON.parse(fs.readFileSync(path.join(ROOT, "config/csp.json"), "utf8"));

// Mismo armado que buildCSPString() en app.js: directivas en el orden del JSON,
// fuentes separadas por espacio, directivas con "; ", las vacias se omiten.
function expectedCsp() {
  return Object.keys(cspConfig)
    .filter((d) => Array.isArray(cspConfig[d]) && cspConfig[d].length > 0)
    .map((d) => `${d} ${cspConfig[d].join(" ")}`)
    .join("; ");
}

test("config/csp.json: directivas que tiene hoy", () => {
  assert.equal(Object.keys(cspConfig)[0], "default-src");
  assert.deepEqual(cspConfig["default-src"], ["'self'"]);
  assert.ok(cspConfig["script-src"].includes("'unsafe-inline'"));
  assert.ok(cspConfig["script-src"].includes("'unsafe-eval'"));
  // Sin report-uri ni report-to: no hay reportes de CSP
  assert.equal(cspConfig["report-uri"], undefined);
  assert.equal(cspConfig["report-to"], undefined);
});

test("pagina HTML: Content-Security-Policy armada desde config/csp.json", async () => {
  const r = await request("/es/sobre-qqw");
  assert.equal(r.status, 200);
  assert.equal(r.headers["content-security-policy"], expectedCsp());
  assert.match(r.headers["content-security-policy"], /^default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval' /);
});

test("la CSP se aplica a todo lo que no es estatico: redirects, errores, JSON, 429", async () => {
  const csp = expectedCsp();
  for (const p of ["/", "/es", "/es/no-existe"]) {
    const r = await request(p);
    assert.equal(r.headers["content-security-policy"], csp, p);
  }
  const t = await request("/api/track", { method: "POST", body: {} });
  assert.equal(t.headers["content-security-policy"], csp);
  // 444 de pais bloqueado: la CSP ya esta puesta antes del limitador
  const sg = await request("/es/sobre-qqw", { headers: { "x-country-code": "SG" } });
  assert.equal(sg.status, 444);
  assert.equal(sg.headers["content-security-policy"], csp);
});

test("los estaticos (express.static) salen sin CSP", async () => {
  for (const p of ["/images/apis-qqw.png", "/jQuery/jquery.min.js", "/bootstrap/js/bootstrap.min.js"]) {
    const r = await request(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers["content-security-policy"], undefined, p);
  }
});

test("la app no manda otros encabezados de seguridad", async () => {
  const r = await request("/es/sobre-qqw");
  for (const h of [
    "content-security-policy-report-only",
    "cross-origin-opener-policy",
    "strict-transport-security",
    "x-content-type-options",
    "x-frame-options",
    "referrer-policy",
    "permissions-policy",
  ]) {
    assert.equal(r.headers[h], undefined, h);
  }
});

test("X-Powered-By: Express sigue puesto", async () => {
  // Comportamiento actual, ver app.js: no hay app.disable("x-powered-by")
  const r = await request("/es/sobre-qqw");
  assert.equal(r.headers["x-powered-by"], "Express");
  const s = await request("/images/apis-qqw.png");
  assert.equal(s.headers["x-powered-by"], "Express");
});

test("no hay endpoint de reportes de CSP", async () => {
  const r = await request("/api/csp-report", {
    method: "POST",
    headers: { "content-type": "application/csp-report" },
    body: JSON.stringify({ "csp-report": { "blocked-uri": "https://x.example" } }),
  });
  assert.equal(r.status, 404);
});
