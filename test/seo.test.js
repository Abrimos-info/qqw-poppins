"use strict";

// lib/seo.js: canonical, hreflang, robots y los 301 de host, slug, barra final y
// querystring. Es la unica copia de la normalizacion del querystring (commit
// 4ba6758, incidente del 2026-11-09: un crawler pedia fichas y paginas estaticas
// con millones de combinaciones de filtros, cada una un MISS y una consulta a la API).

process.env.SITE_EXTRA_HOSTS = "beta.qqw.test, otro.test";

const test = require("node:test");
const assert = require("node:assert/strict");
const { request, api } = require("./helpers/app");
const seo = require("../lib/seo.js");

const MAIN = "quienesquienwiki.sociedad.info";
const TLC = "todosloscontratos.sociedad.info";
const MUJERES = "mujeresenlabolsa.sociedad.info";
const SALUD = "saluddineroycorrupcion.sociedad.info";

// Las fichas consultan la API: un 404 de la API prueba que el pedido paso el
// middleware de seo sin 301.
function apiNotFound(collection) {
  if (collection === "sources") return api.defaultResponder(collection);
  return { error: "not found", data: null, response: { statusCode: 404 } };
}

function get(path, host, extra = {}) {
  return request(path, { headers: Object.assign({ host }, extra) });
}

async function expectRedirect(path, host, location) {
  const r = await get(path, host);
  assert.equal(r.status, 301, `${host}${path} deberia dar 301, dio ${r.status}`);
  assert.equal(r.headers.location, location, `${host}${path}`);
}

async function expectNoRedirect(path, host) {
  const r = await get(path, host);
  assert.notEqual(r.status, 301, `${host}${path} no deberia redirigir (Location ${r.headers.location})`);
  return r;
}

function head(html) {
  return {
    canonical: (html.match(/<link rel="canonical" href="([^"]*)"/) || [])[1],
    alternates: [...html.matchAll(/<link rel="alternate" hreflang="([^"]*)" href="([^"]*)"/g)].map((m) => [m[1], m[2]]),
    robots: [...html.matchAll(/<meta name="robots" content="([^"]*)"/g)].map((m) => m[1]),
  };
}

test.before(() => api.setResponder(apiNotFound));
test.after(() => api.setResponder(null));

// --- Normalizacion del querystring (4ba6758) ---

test("ficha: 301 sin parametros desconocidos, a una ruta relativa", async () => {
  await expectRedirect("/es/personas/abc?foo=1", MAIN, "/es/personas/abc");
  await expectRedirect("/es/expediente/ocds-1?foo=1", MAIN, "/es/expediente/ocds-1");
  await expectRedirect("/es/regiones/mx/mujeresenlabolsa?foo=1", MAIN, "/es/regiones/mx/mujeresenlabolsa");
  await expectRedirect("/es/personas/a%20b?x=1", MAIN, "/es/personas/a%20b");
});

test("ficha: conserva utm_* y los ids de click, en el orden original", async () => {
  await expectRedirect("/es/personas/abc?utm_source=x&foo=1&gclid=2", MAIN, "/es/personas/abc?utm_source=x&gclid=2");
  for (const p of ["utm_source=x", "utm_campaign=y&utm_medium=z", "gclid=1", "gbraid=1", "wbraid=1", "fbclid=1", "msclkid=1", "debug=1", "flag_count=5", "noads=true"]) {
    const r = await expectNoRedirect("/es/personas/abc?" + p, MAIN);
    assert.equal(r.status, 404, p);
  }
});

test("paginas estaticas limpiadas: about, apis, investigations, manual, partners, privacy, license", async () => {
  for (const p of ["sobre-qqw", "herramientas", "investigaciones", "manual", "aliados", "privacidad", "licencia"]) {
    await expectRedirect(`/es/${p}?x=1`, MAIN, `/es/${p}`);
  }
  await expectRedirect("/en/about-qqw?x=1", MAIN, "/en/about-qqw");
});

test("pagina estatica con solo parametros conservados: 200", async () => {
  const r = await expectNoRedirect("/es/sobre-qqw?noads=true&debug=1&flag_count=2", MAIN);
  assert.equal(r.status, 200);
});

test("casos borde del querystring", async () => {
  // ? vacio: 301 a la URL sin ?
  await expectRedirect("/es/sobre-qqw?", MAIN, "/es/sobre-qqw");
  // & sueltos se descartan
  await expectRedirect("/es/sobre-qqw?&utm_source=a", MAIN, "/es/sobre-qqw?utm_source=a");
  // el nombre se decodifica para decidir, pero se conserva tal cual vino
  await expectRedirect("/es/sobre-qqw?utm%5Fsource=a&b=2", MAIN, "/es/sobre-qqw?utm%5Fsource=a");
  // parametro sin valor
  assert.equal((await expectNoRedirect("/es/sobre-qqw?utm_source", MAIN)).status, 200);
  // mayusculas: no es utm_
  await expectRedirect("/es/sobre-qqw?UTM_SOURCE=1", MAIN, "/es/sobre-qqw");
});

test("no limpian el querystring: buscador, inicio, fuentes, microsites", async () => {
  await expectNoRedirect("/es/buscador?foo=1", MAIN);
  await expectNoRedirect("/es/inicio?foo=1", MAIN);
  await expectNoRedirect("/es/entidades-y-fuentes?foo=1", MAIN);
  await expectNoRedirect("/es/salud?x=1", SALUD);
});

test("contacto no pasa por la limpieza: 302 a sociedad.info solo con sus parametros", async () => {
  const r = await get("/es/contacto?foo=1&subject=Hola", MAIN);
  assert.equal(r.status, 302);
  assert.equal(r.headers.location, "https://sociedad.info/contact?subject=Hola");
});

test("fuera de los hosts reales (local, beta, host desconocido) no hay 301 de querystring", async () => {
  for (const h of ["localhost", "beta.qqw.test", "evil.example"]) {
    const r = await expectNoRedirect("/es/sobre-qqw?x=1", h);
    assert.equal(r.status, 200, h);
    await expectNoRedirect("/es/personas/abc?foo=1", h);
  }
});

test("X-Forwarded-Host manda sobre Host", async () => {
  const r = await get("/es/sobre-qqw?x=1", "localhost", { "x-forwarded-host": MAIN });
  assert.equal(r.status, 301);
  assert.equal(r.headers.location, "/es/sobre-qqw");
});

test("POST no pasa por los 301", async () => {
  const r = await request("/es/sobre-qqw?x=1", { method: "POST", headers: { host: MAIN }, body: {} });
  assert.notEqual(r.status, 301);
});

// --- Host, slug y barra final ---

test("pagina de microsite en otro host: 301 absoluto al host del microsite, con el querystring", async () => {
  await expectRedirect("/es/todos-los-contratos?x=1", MAIN, `https://${TLC}/es/todos-los-contratos?x=1`);
  await expectRedirect("/es/salud?x=1", MAIN, `https://${SALUD}/es/salud?x=1`);
});

test("pagina del sitio principal en un microsite: 301 al principal conservando el querystring (dos saltos)", async () => {
  // Comportamiento actual, ver lib/seo.js:196: el 301 de host copia el querystring
  // entero y la limpieza recien ocurre en el segundo pedido.
  await expectRedirect("/es/sobre-qqw?x=1", TLC, `https://${MAIN}/es/sobre-qqw?x=1`);
});

test("slug de otro idioma: 301 al slug del idioma de la URL", async () => {
  await expectRedirect("/en/empresas/abc?x=1", MAIN, "/en/companies/abc?x=1");
});

test("barra final: 301 sin la barra, y la limpieza en un segundo salto", async () => {
  await expectRedirect("/es/sobre-qqw/", MAIN, "/es/sobre-qqw");
  // Comportamiento actual, ver lib/seo.js:199: el 301 de barra conserva el querystring
  await expectRedirect("/es/sobre-qqw/?x=1", MAIN, "/es/sobre-qqw?x=1");
});

test("/es y /en: 301 al inicio del sitio del host", async () => {
  await expectRedirect("/es", TLC, "/es/todos-los-contratos");
  await expectRedirect("/en", MAIN, "/en/home");
  await expectRedirect("/en", "localhost", "/en/home");
});

test("microsite de un solo idioma servido en /en: 200 sin 301", async () => {
  const r = await expectNoRedirect("/en/salud", SALUD);
  assert.equal(r.status, 200);
  assert.equal(head(r.body).canonical, `https://${SALUD}/es/salud`);
});

test("idioma en mayusculas: 500", async () => {
  // Comportamiento actual, ver routes/index.js: Express no distingue mayusculas, la
  // ruta /:lang/... acepta "ES", seo.js no la reconoce y i18n tira "Invalid locale".
  const r = await get("/ES/sobre-qqw?x=1", MAIN);
  assert.equal(r.status, 500);
});

// --- Canonical, hreflang y robots ---

test("canonical y hreflang en el host principal", async () => {
  const r = await get("/es/sobre-qqw", MAIN);
  const h = head(r.body);
  assert.equal(h.canonical, `https://${MAIN}/es/sobre-qqw`);
  assert.deepEqual(h.alternates, [
    ["es", `https://${MAIN}/es/sobre-qqw`],
    ["en", `https://${MAIN}/en/about-qqw`],
    ["x-default", `https://${MAIN}/es/sobre-qqw`],
  ]);
  assert.deepEqual(h.robots, ["index,follow"]);
});

test("host desconocido o local: canonical al host principal (un Host falso no llega al HTML)", async () => {
  for (const host of ["localhost:3001", "evil.example"]) {
    const r = await get("/en/about-qqw", host);
    assert.equal(head(r.body).canonical, `https://${MAIN}/en/about-qqw`, host);
    assert.doesNotMatch(r.body, /evil\.example/);
  }
});

test("host extra (SITE_EXTRA_HOSTS): canonical en ese host", async () => {
  const r = await get("/es/sobre-qqw", "beta.qqw.test");
  assert.equal(head(r.body).canonical, "https://beta.qqw.test/es/sobre-qqw");
  const t = await get("/es/todos-los-contratos", "beta.qqw.test");
  assert.equal(t.status, 200);
  assert.equal(head(t.body).canonical, "https://beta.qqw.test/es/todos-los-contratos");
});

test("buscador: canonical con filtros con valor en orden fijo y page > 1; texto libre noindex", async () => {
  api.setResponder(null);
  try {
    const r = await get("/es/buscador?sort=x&foo=1&page=2&pais=&name=juan&collection=persons", MAIN);
    assert.equal(r.status, 200);
    const h = head(r.body);
    assert.equal(h.canonical, `https://${MAIN}/es/buscador?collection=persons&name=juan&page=2`);
    assert.deepEqual(h.alternates[1], ["en", `https://${MAIN}/en/search?collection=persons&name=juan&page=2`]);
    assert.deepEqual(h.robots, ["noindex,follow"]);
  } finally {
    api.setResponder(apiNotFound);
  }
});

test("microsites: graficos noindex, Mujeres con hreflang emparejado a mano", async () => {
  const g = await get("/es/mujeres-en-la-bolsa/grafico1", MUJERES);
  assert.deepEqual(head(g.body).robots, ["noindex,follow"]);
  assert.equal(head(g.body).canonical, `https://${MUJERES}/es/mujeres-en-la-bolsa/grafico1`);
  const m = await get("/en/women-in-the-stock-exchange", MUJERES);
  assert.deepEqual(head(m.body).alternates, [
    ["es", `https://${MUJERES}/es/mujeres-en-la-bolsa`],
    ["en", `https://${MUJERES}/en/women-in-the-stock-exchange`],
    ["x-default", `https://${MUJERES}/es/mujeres-en-la-bolsa`],
  ]);
});

test("pagina de error: noindex y sin canonical", async () => {
  const r = await get("/es/no-existe", MAIN);
  assert.equal(r.status, 404);
  const h = head(r.body);
  assert.equal(h.canonical, undefined);
  assert.deepEqual(h.robots, ["noindex"]);
});

// --- Funciones puras (candidatas al modulo seo compartido) ---

test("searchQuery: filtros con valor, rangos -min/-max, page > 1, el resto afuera", () => {
  assert.equal(seo.searchQuery({}), "");
  assert.equal(seo.searchQuery({ page: "1" }), "");
  assert.equal(seo.searchQuery({ sort: "x", size: "100", subject: "y", utm_source: "z" }), "");
  assert.equal(
    seo.searchQuery({ page: "3", "importe-contrato-max": "9", "importe-contrato-min": "5", pais: " mx ", collection: "contracts", estado: "" }),
    "?collection=contracts&pais=mx&importe-contrato-min=5&importe-contrato-max=9&page=3",
  );
  assert.equal(seo.searchQuery({ name: ["a", "b"] }), "?name=a");
  assert.equal(seo.searchQuery({ name: "a b&c" }), "?name=a+b%26c");
});

test("entityJsonLd y serialize", () => {
  const canonical = `https://${MAIN}/es/personas/abc`;
  const ld = seo.entityJsonLd("persons", { name: "Ana" }, { canonical }, "es");
  assert.deepEqual(ld["@graph"][1], { "@type": "Person", name: "Ana", url: canonical });
  assert.equal(ld["@graph"][0].itemListElement[1].item, `https://${MAIN}/es/buscador?collection=persons`);
  // contratos: solo breadcrumb
  const c = seo.entityJsonLd("contracts", { contracts: { title: "C" } }, { canonical }, "en");
  assert.equal(c["@graph"].length, 1);
  assert.equal(seo.entityJsonLd("persons", {}, { canonical }, "es"), null);
  assert.equal(seo.serialize({ a: "</script><!--" }), '{"a":"\\u003c/script>\\u003c!--"}');
  assert.equal(seo.serialize(null), "");
});

test("constantes de hosts", () => {
  assert.equal(seo.MAIN_HOST, MAIN);
  assert.deepEqual(seo.SITE_HOSTS, [MAIN, TLC, MUJERES, SALUD]);
});
