"use strict";

// Helper `url` de lib/helpers.js. Commit 13a6ca8: los links a otra vista no
// heredan el querystring de la pagina actual. Antes cada link desde
// /buscador?... o /contacto?... arrastraba los filtros y un crawler siguio las
// combinaciones sin fin (incidente del 2026-11-08 y 09). Solo heredan los links
// sin `view` (filtros y paginacion de la misma pagina).

const test = require("node:test");
const assert = require("node:assert/strict");
const { request } = require("./helpers/app");
const { helpers } = require("../lib/helpers.js");

function url(hash, currentUrl, lang) {
  return helpers.url({ hash, data: { root: { current_url: currentUrl, lang, general: {} } } });
}

test("link a otra vista no hereda el querystring de la pagina actual", () => {
  assert.equal(url({ view: "contacto" }, "/es/buscador?collection=persons&pais=mx", "es"), "/es/contacto");
  assert.equal(url({ view: "licencia" }, "/es/contacto?subject=x&email=y", "es"), "/es/licencia");
  assert.equal(url({ view: "empresas/:id", _id: "abc" }, "/es/buscador?collection=companies&page=3", "es"), "/es/empresas/abc");
});

test("link a otra vista usa el slug del idioma de la pagina", () => {
  assert.equal(url({ view: "license" }, "/en/search?x=1", "en"), "/en/license");
  assert.equal(url({ view: "license" }, "/es/buscador?x=1", "es"), "/es/licencia");
  assert.equal(url({ view: "contacto" }, "/en/search?x=1", "en"), "/en/contact");
});

test("link a otra vista solo lleva los parametros que se le pasan", () => {
  assert.equal(url({ view: "contacto", subject: "Hola" }, "/en/search?collection=persons", "en"), "/en/contact?subject=Hola");
});

test("link sin view (misma pagina) hereda el querystring y pisa lo que se le pasa", () => {
  assert.equal(
    url({ page: 2 }, "/es/buscador?collection=persons&pais=mx&page=1", "es"),
    "/es/buscador?collection=persons&pais=mx&page=2",
  );
  // Cambio de idioma de la misma pagina: conserva filtros y traduce el slug
  assert.equal(url({ lang: "en" }, "/es/buscador?collection=persons", "es"), "/en/search?collection=persons");
});

test("parametros con guion bajo: _id reemplaza :id codificado, _anchor va como #", () => {
  assert.equal(url({ view: "empresas/:id", _id: "a b" }, "/es/buscador", "es"), "/es/empresas/a%20b");
  assert.equal(url({ view: "inicio", _anchor: "top" }, "/es/sobre-qqw?a=1", "es"), "/es/inicio#top");
});

test("valores de parametros normales no se codifican", () => {
  // Comportamiento actual, ver compile() en lib/helpers.js: solo los parametros con _ pasan por encodeURIComponent
  assert.equal(url({ view: "contacto", subject: "Hola mundo&x" }, "/es/inicio", "es"), "/es/contacto?subject=Hola mundo&x");
});

test("vista desconocida o pagina sin vista da /<lang>/unknown", () => {
  assert.equal(url({ view: "no-existe" }, "/es/sobre-qqw?a=1", "es"), "/es/unknown");
  // Comportamiento actual, ver extract(): /es no tiene vista y el link sin view cae en unknown
  assert.equal(url({}, "/es", "es"), "/es/unknown");
});

test("sin lang en root usa el idioma por defecto (es)", () => {
  assert.equal(url({ view: "contacto" }, "/en/search?a=1", undefined), "/es/contacto");
});

test("pagina renderizada: los links a otras vistas no llevan los filtros", async () => {
  const r = await request("/es/buscador?collection=persons&pais=mx&zzz=1");
  assert.equal(r.status, 200);
  // footer-new.hbs: {{url view="license"}}
  assert.match(r.body, /href="\/es\/licencia"/);
  assert.doesNotMatch(r.body, /\/es\/licencia\?/);
});

test("pagina renderizada: el link Reportar fallo mete la URL actual sin codificar en subject", async () => {
  const r = await request("/es/buscador?collection=persons&pais=mx&zzz=1");
  assert.equal(r.status, 200);
  // Comportamiento actual, ver report_modals.hbs y compile() en lib/helpers.js: subject no se codifica,
  // asi que los filtros de la busqueda quedan como parametros sueltos de /es/contacto
  // (el link es rel="nofollow" y /contacto redirige 302 a sociedad.info, que solo pasa subject).
  assert.ok(r.body.includes(
    'href="/es/contacto?subject&#x3D;Errores en /es/buscador?collection&#x3D;persons&amp;pais&#x3D;mx&amp;zzz&#x3D;1">',
  ));
});
