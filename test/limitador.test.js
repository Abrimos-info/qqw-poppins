"use strict";

// Limitador de pedidos (lib/rate-limiter.js, rateLimitMiddleware en app.js) y
// lib/asn-proxy-headers.js. Pasa a nginx con el modulo `limitador`: estas
// pruebas fijan lo que hace la app hoy.

const test = require("node:test");
const assert = require("node:assert/strict");
const { request, withEnv, BROWSER } = require("./helpers/app");
const rl = require("../lib/rate-limiter.js");
const { readProxyAsnHeaders } = require("../lib/asn-proxy-headers.js");

const rnd = () => Math.floor(Math.random() * 250) + 1;
// Prefijo propio de este proceso para que no choque con helpers/app.js (10.x)
const P = `172.${16 + (rnd() % 16)}.${rnd()}`;
let seq = 0;
const ip = () => `${P}.${(++seq % 250) + 1}`;
const key = (name) => `test-${name}-${process.pid}-${Math.random()}`;

// --- asn-proxy-headers ---

test("readProxyAsnHeaders lee x-asn y x-asn-org, con string vacio por defecto", () => {
  assert.deepEqual(readProxyAsnHeaders({ "x-asn": "16509", "x-asn-org": "AMAZON-02" }), { asn: "16509", asnOrg: "AMAZON-02" });
  assert.deepEqual(readProxyAsnHeaders({}), { asn: "", asnOrg: "" });
  assert.deepEqual(readProxyAsnHeaders(undefined), { asn: "", asnOrg: "" });
  assert.deepEqual(readProxyAsnHeaders(null), { asn: "", asnOrg: "" });
});

test("el ASN del proxy llega a las estadisticas por ASN", async () => {
  const asn = "9" + Math.floor(Math.random() * 1e6);
  await request("/es", { headers: { "x-asn": asn, "x-asn-org": "TEST-ORG", "x-country-code": "MX" } });
  const s = rl.getAsnStats().get(asn);
  assert.ok(s, "sin entrada para el ASN");
  assert.equal(s.org, "TEST-ORG");
  assert.equal(s.country, "MX");
  assert.equal(s["A=NON"].vis, 1);
});

// --- Clasificacion ---

test("getAgentType por User-Agent", () => {
  const t = (ua, extra = {}) => rl.getAgentType({ headers: Object.assign({ "user-agent": ua, "accept-language": "es" }, extra) });
  withEnvSync({ NODE_ENV: "production" }, () => {
    assert.equal(t(BROWSER["user-agent"]), null);
    assert.equal(t("Mozilla/5.0 (compatible; GPTBot/1.0)"), "preview");
    assert.equal(t("facebookexternalhit/1.1"), "preview");
    assert.equal(t("ClaudeBot/1.0"), "preview");
    assert.equal(t("Mozilla/5.0 (compatible; Googlebot/2.1)"), "crawler");
    assert.equal(t("Mozilla/5.0 (compatible; bingbot/2.0)"), "crawler");
    assert.equal(t("Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X Build/MMB29P) Chrome/41"), "crawler");
    assert.equal(t("Mozilla/5.0 (compatible; SemrushBot/7)"), "bot");
    assert.equal(t("python-requests/2.31 crawler"), "bot");
    assert.equal(t("HeadlessChrome/120"), "bot");
    assert.equal(t(""), "bot");
    assert.equal(t(BROWSER["user-agent"], { "accept-language": undefined }), "bot");
  });
  withEnvSync({ NODE_ENV: "development" }, () => {
    // fuera de produccion Playwright y headless pasan como humanos
    assert.equal(t("HeadlessChrome/120"), null);
    assert.equal(t("Playwright"), null);
  });
});

test("getClientIP: Deflect, Cloudflare, x-real-ip, primer x-forwarded-for, socket", () => {
  const req = (h) => ({ headers: h, socket: { remoteAddress: "9.9.9.9" } });
  assert.equal(rl.getClientIP(req({ "x-deflect-client-ip": "1.1.1.1", "cf-connecting-ip": "2.2.2.2", "x-real-ip": "3.3.3.3" })), "1.1.1.1");
  assert.equal(rl.getClientIP(req({ "cf-connecting-ip": "2.2.2.2", "x-real-ip": "3.3.3.3" })), "2.2.2.2");
  assert.equal(rl.getClientIP(req({ "x-real-ip": "3.3.3.3", "x-forwarded-for": "4.4.4.4" })), "3.3.3.3");
  assert.equal(rl.getClientIP(req({ "x-forwarded-for": " 4.4.4.4 , 5.5.5.5" })), "4.4.4.4");
  assert.equal(rl.getClientIP(req({})), "9.9.9.9");
  assert.equal(rl.getClientIP({ headers: {} }), "unknown");
});

test("getCDNSource", () => {
  assert.equal(rl.getCDNSource({ headers: { "x-deflect-client-ip": "1" } }), "DFL");
  assert.equal(rl.getCDNSource({ headers: { "cf-connecting-ip": "1" } }), "CF ");
  assert.equal(rl.getCDNSource({ headers: { "x-real-ip": "1" } }), "NGX");
  assert.equal(rl.getCDNSource({ headers: {} }), "DIR");
});

test("getSubnet IPv4, IPv4 mapeada e IPv6", () => {
  assert.equal(rl.getSubnet("43.173.55.10", 24), "43.173.55.x/24");
  assert.equal(rl.getSubnet("43.173.55.10", 16), "43.173.x/16");
  assert.equal(rl.getSubnet("::ffff:43.173.55.10", 24), "43.173.55.x/24");
  assert.equal(rl.getSubnet("2001:db8:1:2::1", 24), "2001:db8:1::/48");
  assert.equal(rl.getSubnet("2001:db8:1:2::1", 16), "2001:db8::/32");
});

test("summarizeUA", () => {
  assert.equal(rl.summarizeUA("Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"), "Googlebot/2.1");
  assert.equal(rl.summarizeUA(BROWSER["user-agent"]), "Chrome/120.0");
  assert.equal(rl.summarizeUA(""), "");
});

// --- Reglas ---

test("cuotas configuradas", () => {
  const q = (t) => [rl.RATE_LIMITS[t].maxAttempts, rl.RATE_LIMITS[t].windowMs / 1000, rl.RATE_LIMITS[t].blockDurationMs / 1000];
  assert.deepEqual(q("preview"), [120, 60, 300]);
  assert.deepEqual(q("crawler"), [600, 60, 300]);
  assert.deepEqual(q("bot"), [30, 60, 300]);
  assert.deepEqual(q("global"), [1000, 300, 600]);
  assert.deepEqual(q("subnet24"), [200, 300, 600]);
  assert.deepEqual(q("subnet16"), [500, 300, 900]);
  assert.deepEqual(q("country:SG"), [0, 0, 0]);
  for (const cc of ["CN", "HK", "NL", "FR", "IE", "BD", "VN", "IN"]) {
    assert.deepEqual(q("country:" + cc), [5, 300, 1800], cc);
  }
});

test("checkRateLimit: cuenta, bloquea al pasar el maximo y escala x2 en cada reincidencia", (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });
  const k = key("esc");
  for (let i = 1; i <= 30; i++) {
    const r = rl.checkRateLimit(k, "bot");
    assert.equal(r.allowed, true);
    assert.equal(r.remaining, 30 - i);
    assert.equal(r.count, i);
  }
  const b1 = rl.checkRateLimit(k, "bot");
  assert.deepEqual([b1.allowed, b1.retryAfter], [false, 300]);
  // sigue bloqueado aunque se venza la ventana de conteo
  t.mock.timers.tick(120_000);
  assert.deepEqual([rl.checkRateLimit(k, "bot").allowed, rl.checkRateLimit(k, "bot").retryAfter], [false, 180]);
  // vence el bloqueo: se resetea y vuelve a contar
  t.mock.timers.tick(181_000);
  for (let i = 1; i <= 30; i++) assert.equal(rl.checkRateLimit(k, "bot").allowed, true);
  const b2 = rl.checkRateLimit(k, "bot");
  assert.deepEqual([b2.allowed, b2.retryAfter], [false, 600]);
});

test("checkRateLimit con un tipo desconocido deja pasar", () => {
  const realError = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(rl.checkRateLimit("x", "no-existe"), { allowed: true, remaining: 999, resetTime: null, retryAfter: 0 });
  } finally {
    console.error = realError;
  }
});

test("checkCountryBlock: SG duro, CN suave por IP, el resto libre", () => {
  assert.deepEqual(rl.checkCountryBlock("SG", "1.2.3.4"), { allowed: false, hard: true });
  assert.deepEqual(rl.checkCountryBlock("", "1.2.3.4"), { allowed: true });
  assert.deepEqual(rl.checkCountryBlock("MX", "1.2.3.4"), { allowed: true });
  const k = key("cn");
  for (let i = 0; i < 5; i++) assert.equal(rl.checkCountryBlock("CN", k).allowed, true);
  assert.deepEqual(rl.checkCountryBlock("CN", k), { allowed: false, hard: false, retryAfter: 1800 });
});

// --- Middleware ---

test("humano: pasa", async () => {
  const r = await request("/es/sobre-qqw", { ip: ip() });
  assert.equal(r.status, 200);
});

test("pais con bloqueo duro (SG): 444 sin cuerpo", async () => {
  const r = await request("/es/sobre-qqw", { ip: ip(), headers: { "x-country-code": "SG" } });
  assert.equal(r.status, 444);
  assert.equal(r.body, "");
});

test("preview (FB, GPTBot) no pasa por el bloqueo de pais", async () => {
  const r = await request("/es", { ip: ip(), headers: { "x-country-code": "SG", "user-agent": "facebookexternalhit/1.1" } });
  assert.equal(r.status, 301);
});

test("pais con bloqueo suave (CN): 5 pedidos por IP y despues 429 con Retry-After 1800", async () => {
  const a = ip();
  for (let i = 0; i < 5; i++) {
    assert.equal((await request("/es", { ip: a, headers: { "x-country-code": "CN" } })).status, 301);
  }
  const r = await request("/es", { ip: a, headers: { "x-country-code": "CN" } });
  assert.equal(r.status, 429);
  assert.equal(r.headers["retry-after"], "1800");
  assert.equal(r.body, "Too Many Requests");
  // otra IP del mismo pais tiene su propia cuota
  assert.equal((await request("/es", { ip: ip(), headers: { "x-country-code": "CN" } })).status, 301);
});

test("bot: 30 pedidos por minuto y despues 429 con Retry-After 300", async () => {
  const a = ip();
  const ua = { "user-agent": "SemrushBot/7" };
  for (let i = 0; i < 30; i++) assert.equal((await request("/es", { ip: a, headers: ua })).status, 301);
  const r = await request("/es", { ip: a, headers: ua });
  assert.equal(r.status, 429);
  assert.equal(r.headers["retry-after"], "300");
});

test("bot: los POST dan 403 Forbidden", async () => {
  const r = await request("/es/enviar", { method: "POST", ip: ip(), headers: { "user-agent": "Googlebot/2.1" }, body: {} });
  assert.equal(r.status, 403);
  assert.equal(r.body, "Forbidden");
});

test("la IP sale de x-real-ip (detras de nginx), no del socket", async () => {
  // dos IPs distintas en x-real-ip: cuotas separadas aunque el socket sea el mismo
  const ua = { "user-agent": "SemrushBot/7" };
  const a = ip();
  for (let i = 0; i < 31; i++) await request("/es", { ip: a, headers: ua });
  assert.equal((await request("/es", { ip: a, headers: ua })).status, 429);
  assert.equal((await request("/es", { ip: ip(), headers: ua })).status, 301);
});

test("subred /24 en produccion: 200 pedidos de humanos y despues 429 con Retry-After 600", async () => {
  await withEnv({ NODE_ENV: "production" }, async () => {
    const net = `192.168.${rnd()}`;
    for (let i = 1; i <= 200; i++) {
      const r = await request("/es", { ip: `${net}.${i}` });
      assert.equal(r.status, 301, `pedido ${i}`);
    }
    const r = await request("/es", { ip: `${net}.201` });
    assert.equal(r.status, 429);
    assert.equal(r.headers["retry-after"], "600");
  });
});

test("fuera de produccion localhost no cuenta por subred", async () => {
  await withEnv({ NODE_ENV: "development" }, async () => {
    const before = rl.checkRateLimit("127.0.0.x/24", "subnet24").count;
    await request("/es", { ip: "127.0.0.1" });
    const after = rl.checkRateLimit("127.0.0.x/24", "subnet24").count;
    assert.equal(after, before + 1); // solo el +1 de esta consulta
  });
});

test("linea de log por pedido de humano: formato fijo", async () => {
  const lines = [];
  const realLog = console.log;
  console.log = (...a) => lines.push(a);
  try {
    await request("/es", { ip: "10.250.250.250", headers: { "x-country-code": "MX" } });
    await new Promise((r) => setImmediate(r));
  } finally {
    console.log = realLog;
  }
  const line = lines.find((l) => l[2] === "/es");
  assert.ok(line, JSON.stringify(lines));
  assert.equal(line[1], 301);
  // fecha hora metodo duracion tag IP pedidos/subred pais via UA
  assert.match(line[0], /^\d{8} \d{2}:\d{2}:\d{2} GET  +\d+ms A=NON 10\.250\.250\.250 +\d+(\/\d+ *| {4}) MX NGX Chrome\/120\.0 {8}$/);
});

function withEnvSync(vars, fn) {
  const prev = {};
  for (const k of Object.keys(vars)) {
    prev[k] = process.env[k];
    process.env[k] = vars[k];
  }
  try {
    fn();
  } finally {
    for (const k of Object.keys(prev)) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
}
