"use strict";

// Cache-Control por tipo de respuesta. express-cache-controller arma el header
// desde res.cacheControl al escribir los headers. Por defecto { noCache: true };
// setCache() en lib/lib.js (commit ef90b19) pone a las paginas 10 min en el
// navegador y un mes en Cloudflare (s-maxage), salvo en staging.
// helpers.env() es NODE_ENV o "staging", y se lee en cada pedido.

const test = require("node:test");
const assert = require("node:assert/strict");
const { request, withEnv, startApp, api } = require("./helpers/app");

const PAGE_PROD = "public,max-age=600,s-maxage=2592000";
const PAGE_STAGING = "public,max-age=0,s-maxage=0";
const DEFAULT = "no-cache,max-age=0";
const ERROR = "no-store,no-cache,max-age=0";

function entity(collection) {
  if (collection === "sources") return api.defaultResponder(collection);
  if (collection === "summaries") return { error: null, data: { data: [] }, response: { statusCode: 200 } };
  return {
    error: null,
    response: { statusCode: 200 },
    data: { data: [{ id: "abc", name: "Empresa de prueba", classification: ["company"] }] },
  };
}

const PAGES = ["/es/inicio", "/es/buscador?collection=persons", "/es/sobre-qqw", "/es/entidades-y-fuentes", "/en/about-qqw"];

test("paginas en produccion: public, 10 min navegador, 30 dias CDN", async () => {
  await withEnv({ NODE_ENV: "production" }, async () => {
    for (const p of PAGES) {
      const r = await request(p);
      assert.equal(r.status, 200, p);
      assert.equal(r.headers["cache-control"], PAGE_PROD, p);
    }
  });
});

test("paginas en staging (sin NODE_ENV): public con max-age y s-maxage en 0", async () => {
  await withEnv({ NODE_ENV: undefined }, async () => {
    for (const p of PAGES) {
      const r = await request(p);
      assert.equal(r.headers["cache-control"], PAGE_STAGING, p);
    }
  });
});

test("cualquier NODE_ENV que no sea staging cachea como produccion", async () => {
  // Comportamiento actual, ver setCache() en lib/lib.js: compara con "staging", asi que development tambien cachea un mes
  await withEnv({ NODE_ENV: "development" }, async () => {
    const r = await request("/es/sobre-qqw");
    assert.equal(r.headers["cache-control"], PAGE_PROD);
  });
});

test("ficha en produccion: mismo Cache-Control de pagina", async () => {
  api.setResponder(entity);
  try {
    await withEnv({ NODE_ENV: "production" }, async () => {
      const r = await request("/es/empresas/abc");
      assert.equal(r.status, 200);
      assert.equal(r.headers["cache-control"], PAGE_PROD);
    });
  } finally {
    api.setResponder(null);
  }
});

test("redirects de la app, de seo y de contacto: no-cache", async () => {
  await withEnv({ NODE_ENV: "production" }, async () => {
    for (const [p, status] of [["/", 302], ["/es", 301], ["/buscador", 302], ["/personas", 302], ["/es/contacto?subject=x", 302]]) {
      const r = await request(p);
      assert.equal(r.status, status, p);
      assert.equal(r.headers["cache-control"], DEFAULT, p);
    }
    const s = await request("/es/sobre-qqw?x=1", { headers: { host: "quienesquienwiki.sociedad.info" } });
    assert.equal(s.status, 301);
    assert.equal(s.headers["cache-control"], DEFAULT);
  });
});

test("JSON de /api/track y respuestas del limitador: no-cache", async () => {
  const t = await request("/api/track", { method: "POST", body: { event: "x" }, headers: { origin: "https://quienesquienwiki.sociedad.info" } });
  assert.equal(t.headers["cache-control"], DEFAULT);
  const sg = await request("/es/sobre-qqw", { headers: { "x-country-code": "SG" } });
  assert.equal(sg.status, 444);
  assert.equal(sg.headers["cache-control"], DEFAULT);
});

test("errores: no-store (el res.set del errorHandler lo pisa express-cache-controller)", async () => {
  await withEnv({ NODE_ENV: "production" }, async () => {
    const r = await request("/es/no-existe");
    assert.equal(r.status, 404);
    // Comportamiento actual, ver app.js:304-305: el header final sale de res.cacheControl, no de res.set
    assert.equal(r.headers["cache-control"], ERROR);
  });
});

test("inicio sin fuentes de la API: no-store", async () => {
  const { app } = await startApp();
  const saved = app.locals.sources;
  app.locals.sources = undefined;
  try {
    await withEnv({ NODE_ENV: "production" }, async () => {
      const r = await request("/es/inicio");
      assert.equal(r.status, 200);
      assert.equal(r.headers["cache-control"], ERROR);
    });
  } finally {
    app.locals.sources = saved;
  }
});

test("estaticos: public, max-age=60000 (maxAge 60000000 ms), sin pasar por express-cache-controller", async () => {
  for (const p of ["/images/apis-qqw.png", "/jQuery/jquery.min.js", "/bootstrap/js/bootstrap.min.js"]) {
    const r = await request(p);
    assert.equal(r.status, 200, p);
    assert.equal(r.headers["cache-control"], "public, max-age=60000", p);
    assert.ok(r.headers.etag, p);
    assert.ok(r.headers["last-modified"], p);
  }
});
