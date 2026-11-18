"use strict";

// Preload de pruebas: reemplaza el paquete `qqw` (cliente de la API de QQW) por un
// doble en memoria y hace que los setInterval no mantengan vivo el proceso.
// Se usa con require() desde las pruebas o con `node --require` para bin/www.
// Nada de esto sale a la red.

const Module = require("module");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");

// lib/rate-limiter.js arranca setInterval sin unref al cargarse.
const realSetInterval = global.setInterval;
global.setInterval = function (...args) {
  const t = realSetInterval(...args);
  if (t && typeof t.unref === "function") t.unref();
  return t;
};

// Respuesta por defecto de la API: { error, data, response } como node-qqw.
const calls = [];
let responder = defaultResponder;

function defaultResponder(collection) {
  if (collection === "sources") {
    return { error: null, data: { data: { collections: {} } }, response: { statusCode: 200 } };
  }
  return { error: null, data: { data: [], count: 0, pages: 0 }, response: { statusCode: 200 } };
}

function FakeQqw(options) {
  this.options = options;
}
FakeQqw.prototype.get_promise = function (collection, params) {
  calls.push({ collection, params: Object.assign({}, params) });
  const delay = parseInt(process.env.TEST_QQW_DELAY_MS || "0", 10);
  const result = responder(collection, params);
  return new Promise((resolve) => setTimeout(() => resolve(result), delay));
};
FakeQqw.calls = calls;
FakeQqw.setResponder = (fn) => { responder = fn || defaultResponder; };
FakeQqw.defaultResponder = defaultResponder;

const qqwPath = require.resolve("qqw", { paths: [ROOT] });
const fakeModule = new Module(qqwPath);
fakeModule.filename = qqwPath;
fakeModule.loaded = true;
fakeModule.exports = FakeQqw;
require.cache[qqwPath] = fakeModule;

// Variables de entorno sin red: los CSV se leen de config/*.csv (la URL no se usa
// si el archivo local existe), sin feed RSS y con la API en un host que no existe.
const ENV_DEFAULTS = {
  CSVSETTINGS_GENERAL_URL: "http://csv.invalid/general",
  CSVSETTINGS_BUSCADORES_URL: "http://csv.invalid/buscadores",
  CSVSETTINGS_NOTAS_URL: "http://csv.invalid/notas",
  FEED_URL: "",
  API_BASE: "http://api.invalid",
  PITRACK_URL: "",
};
for (const [k, v] of Object.entries(ENV_DEFAULTS)) {
  if (!(k in process.env)) process.env[k] = v;
}

// Para las pruebas de bin/www: avisa por stderr con que argumentos se llamo a
// listen y en que direccion quedo escuchando.
if (process.env.TEST_REPORT_LISTEN) {
  const http = require("http");
  const realListen = http.Server.prototype.listen;
  http.Server.prototype.listen = function (...args) {
    const [port, host] = args;
    this.once("listening", () => {
      process.stderr.write("TEST_LISTENING " + JSON.stringify({ port, host, address: this.address() }) + "\n");
    });
    return realListen.apply(this, args);
  };
}

// lib/const.js importa un archivo de constantes alternativo si esta seteada.
delete process.env.QQW_REPLACEMENT_CONST;

module.exports = FakeQqw;
