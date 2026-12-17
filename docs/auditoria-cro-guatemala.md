# Auditoría CRO — `/guatemala` vs `country.pug`
**Fecha:** 2026-05-12  
**Fuente de mejoras:** CRO guatemala — landing pais.md  
**Plantilla auditada:** `sociedad-web-front/templates/country.pug`

---

## Metodología

Para cada mejora propuesta en el documento CRO se evalúa:
- **Estado actual** en `country.pug`
- **Esfuerzo técnico** (S / M / L)
- **Riesgo SEO** (Bajo / Medio / Alto)
- **Veredicto preliminar** (Quick win / Planificar / Descartar / Más info)

---

## Quick wins ya en plan (sección 2)

### #1 — Módulo de venta dentro de `/guatemala` (entre Top 10)

**Veredicto:** 🚀 Implementar. Ver diseño completo en sección 3.1.

---

### #2 — Botón "Generar informe" en celdas de proveedor (popup modal)

**Estado actual:** Las celdas de proveedor en los cuatro lugares donde aparecen (`tab-active` y `tab-amount` de companies, L242 y L267) tienen un único `a.link` al perfil. Sin acción comercial.

**Mecanismo confirmado:** `buscador.pug` ya implementa exactamente esto para búsquedas de tipo supplier en GT (L261-270). Un `button.secondaryButtonSmall.search-report-btn` con `data-*` attributes llama a `openPurchaseModalFromSearch(this)`, que abre `purchaseModal` (usuario logueado) o `loginModal` (invitado) — con el proveedor pre-cargado en ambos casos. No hay dependencia del checkout con `prefill`.

**Implementación actual en buscador.pug:**
```pug
if isGTSearch
    td(role="cell").alignCenter
        button.secondaryButtonSmall.search-report-btn(
            type="button"
            data-supplier-id=elem._source.id
            data-country-code=elemCountry.code
            data-country-slug=elemCountry.slug
            data-company-name=(elem._source.name || '')
            onclick="openPurchaseModalFromSearch(this)"
        ) #{_("informes.get_report",req.lang)}
```

**Implementación propuesta para country.pug** (condicionado a `country.code === 'GT'`):
```pug
if country.code === 'GT' && hasSupplier
    button.secondaryButtonSmall.search-report-btn(
        type="button"
        data-supplier-id=supplierData.id
        data-country-code=req.country.code
        data-country-slug=req.country.slug
        data-company-name=(supplierData.name || '')
        onclick="openPurchaseModalFromSearch(this)"
    ) #{_("informes.get_report",req.lang)}
```

**Plan de implementación:** Mover el botón HTML y la función `openPurchaseModalFromSearch` a un nuevo mixin en `mixins.pug` (ej. `+reportButton(...)`), reemplazar el bloque inline en `buscador.pug` (L263-270 + L411-444), y usar `+reportButton(...)` en `country.pug`. El `<script>` con la función debe vivir fuera del mixin (al final de `mixins.pug` o en un partial) para no emitirse más de una vez por página.

**Puntos de cambio:**
- `mixins.pug`: nuevo mixin `reportButton` + script global
- `buscador.pug` L263-270 + L411-444: reemplazar con `+reportButton(...)`
- `country.pug` L242: tabla `tab-active` proveedores (más activos)
- `country.pug` L267: tabla `tab-amount` proveedores (por monto)
- *(Instituciones/entidades no aplica — el popup es de informe de proveedor, no de comprador)*

**Esfuerzo técnico:** S — refactor limpio con patrón ya probado en producción.

**Riesgo SEO:** Bajo.

**Bloqueadores:** Ninguno. El modal ya funciona en producción.

**Veredicto:** 🚀 Implementar. Ver diseño completo en sección 3.2.

---

### #3 — "Guatemala" en el menú principal cuando la sesión es GT

**Estado actual:** Ya implementado. `head.pug` L353-358 tiene lógica de país: cuando `country` está poblada (como ocurre en `/guatemala`), el logo apunta a `/guatemala` y el botón de búsqueda apunta a `/guatemala/`. El menú ya es contextual al país activo.

**Veredicto:** ✅ Ya existe. No requiere trabajo adicional.

---

### #4 — Variante de homepage GT por geo IP / UTM `country=gt`

**Veredicto:** ⏭️ Fuera del scope de esta auditoría. Tiene documento propio: `CRO homepage — variante GT.md`.

---

## High-impact changes (sección 3)

### 3.1 — Módulo de venta — diseño concreto

**Estado actual:** Ver #1 arriba. No existe.

**Implementación concreta:**

Dos instancias dentro de `if country.code === 'GT'`:

**Módulo principal** — insertar entre `div.companies.card` (L272) y `div.institutions.card` (L280):

```pug
if country.code === 'GT'
    div.countryPromoModule#moduleSaleIntermediate
        p.promoTitle ¿Querés el informe completo de alguna de estas empresas?
        p.promoDetail Contratos, sanciones, representantes y 5 años de historial. Generado en 30 segundos.
        p.promoRegulatory Desde 2024, las empresas que contratan con el Estado deben verificar a sus contrapartes. Multas SIB desde Q50,000 por incumplimiento.
        div.promoActions
            a.primaryButtonLarge(
                href="/informes"
                onclick="track('click','country','module_sale_intermediate',null,'get_report')"
            ) Verificar una empresa — $9.99
            span.promoDivider ó
            a.secondaryButtonLarge(
                href="/pricing?plan=monthly_1"
                onclick="track('click','country','module_sale_intermediate',null,'subscribe')"
            ) Suscribirme — $5.99/mes (~Q48)
```

**Módulo simplificado** — insertar entre `div.cardFooter` del blog (L396) y `div.fuentes.card` (L397):

```pug
if country.code === 'GT'
    div.countryPromoModule#moduleSaleFinal
        p.promoTitle Verificá a cualquier empresa guatemalteca por $9.99
        a.primaryButtonLarge(
            href="/informes"
            onclick="track('click','country','module_sale_final',null,'get_report')"
        ) Generar un informe
```

**Precios:** se usan los mismos que en `/pricing` — `$9.99` para pack_1 y `$5.99/mes (~Q48)` para monthly_1. No dependen de variables de contexto, son strings hardcodeados en español igual que en `strings.es.json`.

**Tracking Pitrack/Brevo:** los CTAs llaman a `track()` directamente en el `onclick`. El parámetro `block` diferencia los dos módulos. Esto permite validar la hipótesis de que el módulo intermedio convierte ≥3× más que el final.

**Esfuerzo técnico:** S — HTML estático + listener JS de 5 líneas.

**Veredicto:** 🚀 Implementar. Quick win sin dependencias externas.

---

### 3.2 — Botón "Generar informe" en tablas de proveedores — diseño concreto

Ver análisis completo en #2. Resumen de implementación:

- Patrón: `button.secondaryButtonSmall.search-report-btn` con `onclick="openPurchaseModalFromSearch(this)"` y `data-supplier-id`, `data-country-code`, `data-country-slug`, `data-company-name`.
- Condicionado a `country.code === 'GT' && hasSupplier`.
- La función `openPurchaseModalFromSearch` y su `<script>` se mueven a un mixin en `mixins.pug` para compartirlo con `buscador.pug`.
- **Instituciones/entidades no aplican** — el informe es de proveedor, no de comprador.

**Puntos de cambio:**
- `mixins.pug`: nuevo mixin `reportButton` + script global
- `buscador.pug` L263-270 + L411-444: reemplazar con `+reportButton(...)`
- `country.pug` L242: tabla `tab-active` proveedores
- `country.pug` L267: tabla `tab-amount` proveedores

**Esfuerzo técnico:** S.

**Veredicto:** 🚀 Implementar. Patrón probado en producción, sin dependencias externas.

---

### 3.3 — Banda lateral persistente (sticky)

**Veredicto:** ❌ Descartado. El espacio lateral en desktop está ocupado por skyscrapers de AdSense — añadir una banda sticky competiría con ese inventario publicitario. Los módulos inline (3.1) cubren la misma necesidad sin ese conflicto.

---

### 3.4 — Captura de NIT como entry point al funnel (buscador al inicio)

**Veredicto:** ✅ Ya existe. El `+buscador(filters,lang)` en `country.pug` L55-56 ya está al inicio de `/guatemala` (condicionado a `country.active`, que Guatemala cumple). Lleva a `/search` con el país prefiltrado, donde ya aparece el botón de informe para cada proveedor GT. El flujo completo ya funciona.

---

### 3.5 — Banda regulatoria "¿Por qué verificar?" (KYC/AML/multas SIB)

**Veredicto:** ✅ Absorbido por 3.1. El argumento regulatorio es el copy de apoyo del módulo de venta — aparece justo antes del CTA donde tiene mayor impacto, en lugar de flotar solo arriba de las tablas sin conexión directa con la compra. Ver `p.promoRegulatory` en la implementación de 3.1.

---

### 3.6 — Editorial → CTA inline en artículos

**Veredicto:** ⏭️ Fuera de scope. Los CTAs inline dentro del cuerpo de los artículos requieren cambios en `blogentry.pug` y en el CMS — el contenido viene de `post.content` renderizado como HTML directo, no hay puntos de inserción en el template. Auditar por separado en el contexto de `blogentry.pug`.

---

### 3.7 — Sección "Sanciones recientes"

**Veredicto:** ❌ No implementable. Se decidió que las sanciones no se exponen en `sociedad-web-front`, por lo que no hay datos disponibles para este template.

---

## Copy alternatives (sección 5)

### 5.1 — Hero de `/guatemala`

**Estado actual verificado:**
- **H1:** *"Explora contratos públicos de 🇬🇹 Guatemala"* — keyword correcta para SEO, no tocar. El cambio afectaría a todos los países (`country.main_title` es compartido).
- **Subtítulo:** *"Datos oficiales actualizados sobre contratos, entidades contratantes y proveedores registrados."* — genérico, sin gancho comercial, misma cadena para todos los países.

**Implementación:** condicional `if country.code === 'GT'` en `country.pug` L54 usando una clave de traducción específica, con fallback a la cadena genérica para otros países.

```pug
if country.code === 'GT'
    p #{_("country.gt.main_subtitle", req.lang)}
else
    p #{_("country.main_subtitle", req.lang)}
```

Añadir la clave `country.gt.main_subtitle` en los tres archivos de strings:

- `strings.es.json`: *"Verificá empresas guatemaltecas antes de firmar. Contratos públicos, sanciones e inhabilitaciones de Guatecompras en cada informe. $9.99 por empresa."*
- `strings.en.json`: *"Verify Guatemalan companies before signing. Public contracts, sanctions and Guatecompras debarments included in every report. $9.99 per company."*
- `strings.pt.json`: *"Verifique empresas guatemaltecas antes de assinar. Contratos públicos, sanções e inabilitações do Guatecompras em cada relatório. $9.99 por empresa."*

**Esfuerzo técnico:** S.

**Veredicto:** 🚀 Implementar.

---

### 5.2 — CTA primario en el módulo de venta

Resuelto dentro de 3.1 — los textos de CTA están definidos en el módulo de venta. El sticky footer fue descartado (3.3).

---

## Métricas a instrumentar (sección 7)

**Mecanismo:** `track(event, location, block, alternative, action, additionalData)` en `behavior.js` L34. Envía a Pitrack vía `/api/track` y reenvía a Brevo simultáneamente (salvo eventos en `BREVO_SKIP_EVENTS`). Se llama desde JS inline en el template con `onclick`.

**Estado actual:** `country.pug` no llama a `track()` en ningún punto. Los clicks a proveedores/entidades no se instrumentan.

**Eventos a añadir:**

| Evento | location | block | action | Dónde | Esfuerzo |
|---|---|---|---|---|---|
| `click` | `country` | `top10_suppliers` | `view_profile` | Celdas de proveedor (L242, L267) | S |
| `click` | `country` | `top10_suppliers` | `get_report` | Botón informe en tablas (L242, L267) | S — ya en el botón via `openPurchaseModalFromSearch` |
| `click` | `country` | `top10_buyers` | `view_profile` | Celdas de institución (L332, L352) | S |
| `click` | `country` | `module_sale_intermediate` | `get_report` | CTA módulo intermedio (3.1) | S |
| `click` | `country` | `module_sale_intermediate` | `subscribe` | CTA monthly_1 módulo intermedio (3.1) | S |
| `click` | `country` | `module_sale_final` | `get_report` | CTA módulo final (3.1) | S |
| `scroll` | `country` | `editorial` | `reached` | Sección `div.analisis.card` | S (Intersection Observer — `scroll` está en BREVO_SKIP_EVENTS, llega a Pitrack) |

**Ejemplo de llamada** para el click en proveedor del Top 10:
```js
onclick="track('click', 'country', 'top10_suppliers', null, 'view_profile', {supplier_id: '#{supplierData.id}', position: #{loop.index}})"
```

**Nota:** `click_sticky_cta` eliminado — banda sticky descartada (3.3). El campo `page_country` lo añade `track()` automáticamente desde `window.country`.

---

## Resumen ejecutivo de la auditoría

| # | Mejora | Veredicto | Esfuerzo | Depende de |
|---|---|---|---|---|
| 2.1 | Módulo de venta intermedio | ✅ Quick win | S | — |
| 2.2 | Botón informe en tabla proveedores (popup modal) | ✅ Quick win | S | — |
| 2.3 | Guatemala en menú | ✅ Ya existe | — | — |
| 2.4 | Variante homepage GT | ⏭️ Otro documento | — | `CRO homepage — variante GT.md` |
| 3.1 | Módulo de venta (diseño) | ✅ Quick win | S | — |
| 3.2 | Botón informe en tabla proveedores (diseño detallado) | ✅ Quick win | S | — |
| 3.3 | Banda sticky lateral | ❌ Descartado | — | Conflicto con skyscrapers AdSense |
| 3.4 | Buscador NIT entry point | ✅ Ya existe | — | — |
| 3.5 | Banda regulatoria KYC/AML | ✅ Absorbido por 3.1 | — | Copy dentro del módulo de venta |
| 3.6 | CTAs inline editorial | ⏭️ Fuera de scope | — | Requiere `blogentry.pug` + CMS |
| 3.7 | Sección sanciones recientes | ❌ No implementable | — | Sanciones no expuestas en sociedad-web-front |
| 5.1 | Copy subtítulo Guatemala | 🚀 Implementar | S | — |
| 7 | Instrumentación Pitrack/Brevo | 🚀 Implementar | S | — |

**Ítems a implementar** (sin dependencias externas, orden sugerido):
1. **5.1** — Subtítulo GT-específico (`country.gt.main_subtitle` en tres archivos de strings + condicional en `country.pug` L54)
2. **3.1** — Módulo de venta × 2 (intermedio + final) con copy regulatorio y `track()` en CTAs
3. **3.2 / #2** — Botón "Generar informe" en tablas de proveedores (mixin en `mixins.pug`, refactor en `buscador.pug`, uso en `country.pug` L242 y L267)
4. **7** — Instrumentación Pitrack/Brevo: `track()` en clicks de Top 10 proveedores, Top 10 compradores, y Intersection Observer en sección editorial
