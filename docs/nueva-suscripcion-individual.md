# Spec: Suscripción Inicial / Starter ($5.99/mes)

**Estado:** En desarrollo  
**Branch:** `feat-individual-subscription`

---

## Resumen

Se agrega un nuevo plan de suscripción mensual orientado a usuarios individuales. Incluye 1 informe completo por mes y elimina la publicidad de Adsense y Taboola. El cupón INFORMEGRATIS y el banner de "informe gratis" se eliminan de la experiencia.

---

## Nombres y IDs

| Campo | Valor |
|-------|-------|
| Plan ID mensual | `monthly_1` |
| Plan ID anual | `yearly_1` |
| Nombre ES / PT | **Inicial** |
| Nombre EN | **Starter** |
| Precio mensual | $5.99 USD/mes |
| Precio anual | $59.99 USD/año (~$5.00/mes, ahorra $11.89) |
| Precio GTQ mensual | ~Q48/mes |
| Precio GTQ anual | ~Q480/año |

---

## Cambios en el producto

### Lo que se quita
- El banner de bienvenida "Informe gratis" (`bannerState === 'logged_in_no_report'`) en `/pricing`
- El cupón INFORMEGRATIS deja de mostrarse/auto-completarse (el registro en la DB puede desactivarse)

### Lo que se agrega

**Plan `monthly_1` / `yearly_1` (Inicial / Starter):**
- Precio: $5.99 USD/mes o $59.99 USD/año
- Informes incluidos: 1 por mes (se renueva cada ciclo, no se acumula)
- Beneficio especial: sin publicidad de Adsense/Taboola (NOADS)
- Compatible con packs adicionales (se pueden comprar reportes extra si se necesitan)
- Pago desde el primer momento, sin período de prueba
- Cancelación libre desde el portal de Stripe

---

## Impacto en la experiencia de usuario

### `/pricing`
- **Banner de bienvenida actualizado:**
  - Estado `anonymous`: se promueve la suscripción individual en lugar del informe gratis
  - Estado `logged_in_no_report`: se promueve la suscripción individual ($5.99/mes) en lugar del informe gratis
  - El estado `survey` puede mantenerse igual o adaptarse
- **Nuevas tarjetas de planes:** Se agrega una tarjeta "Individual" como primera opción de suscripción
- **Tabla de comparación:** Se agrega columna "Individual" con sus features

### Modal de compra (`#purchaseModal`)
- Se agrega `individual_monthly` en el tab de Suscripciones como primera opción (mensual)
- No tiene versión anual (solo mensual)

### Publicidad
- Usuarios con `individual_monthly` activo ven la web sin Adsense ni Taboola
- Los banners propios de la plataforma (CTAs de informes, banners internos) se mantienen
- La lógica se implementa en `views.js`: si el usuario tiene un plan activo con `has_noads = true`, se pasa `hideAds: true` al template

---

## Cambios técnicos

### Base de datos

**Migration `019_monthly1_starter_plan.sql`:**
```sql
-- 1. Agregar columna has_noads a la tabla plans
ALTER TABLE plans ADD COLUMN IF NOT EXISTS has_noads BOOLEAN DEFAULT FALSE;

-- 2. Plan mensual: monthly_1
INSERT INTO plans (
  id, product_id, name, description,
  plan_type, billing_period, report_type, report_quantity,
  is_unlimited, price_usd, price_gtq,
  stripe_price_id_usd_test, stripe_price_id_usd_live,
  has_noads, is_active, display_order
) VALUES (
  'monthly_1', 'full_report', 'Inicial', '1 informe completo por mes, sin publicidad',
  'subscription', 'monthly', 'full', 1, FALSE,
  5.99, 47.99,
  'price_XXXX_test', 'price_XXXX_live',   -- crear en Stripe primero
  TRUE, FALSE, 0
) ON CONFLICT (id) DO NOTHING;

-- 3. Plan anual: yearly_1
INSERT INTO plans (
  id, product_id, name, description,
  plan_type, billing_period, report_type, report_quantity,
  is_unlimited, price_usd, price_gtq,
  stripe_price_id_usd_test, stripe_price_id_usd_live,
  has_noads, is_active, display_order
) VALUES (
  'yearly_1', 'full_report', 'Inicial Anual', '1 informe completo por mes, facturación anual, sin publicidad',
  'subscription', 'yearly', 'full', 1, FALSE,
  59.99, 479.99,
  'price_XXXX_test', 'price_XXXX_live',   -- crear en Stripe primero
  TRUE, FALSE, 1
) ON CONFLICT (id) DO NOTHING;

-- Activar cuando los Stripe price IDs estén cargados:
-- UPDATE plans SET stripe_price_id_usd_test='...', stripe_price_id_usd_live='...', is_active=TRUE WHERE id='monthly_1';
-- UPDATE plans SET stripe_price_id_usd_test='...', stripe_price_id_usd_live='...', is_active=TRUE WHERE id='yearly_1';

-- Desactivar INFORMEGRATIS:
-- UPDATE coupons SET is_active = FALSE WHERE code = 'INFORMEGRATIS';
```

> Los Stripe price IDs se crean en el dashboard de Stripe antes de ejecutar la migración.

### Stripe
- Crear product "Individual" en Stripe (test + live)
- Crear price: $5.99 USD/month, recurring
- Guardar los `price_id` en la migración

### `lib/views.js`
- Extender la función que construye el contexto de las vistas para verificar si el usuario tiene algún plan activo con `has_noads = true`
- Si es así, pasar `hideAds: true` junto con el resto de la data
- Aplica a todas las páginas que pasan por `buildViewData` (supplier, buyer, search, home, etc.)

### `templates/pricing.pug`
- Quitar el bloque `bannerState === 'logged_in_no_report'` con INFORMEGRATIS
- Agregar tarjeta "Individual" en el grid de suscripciones
- Actualizar tabla de comparación con columna "Individual"
- Actualizar banner de bienvenida para `logged_in_no_report` → promover suscripción individual

### `templates/partials/purchase-modal.pug`
- Agregar opción `individual_monthly` en el tab de Suscripciones (antes de `monthly_10`)
- Solo versión mensual (sin toggle de anual para este plan)

### `config/strings.es.json` / `strings.en.json`
- Nuevas claves para el plan Individual: nombre, precio, features, CTA

### INFORMEGRATIS
- `UPDATE coupons SET is_active = FALSE WHERE code = 'INFORMEGRATIS';` como parte de la migración (o hacer el UPDATE por separado en producción)
- Quitar el auto-completado de INFORMEGRATIS en `pricing.pug` línea 130

---

## Definición de "sin publicidad"

| Tipo | ¿Se quita con NOADS? |
|------|---------------------|
| Adsense (interstitials/vignettes) | ✅ Sí |
| GAM/AdPlus banner leaderboard | ✅ Sí |
| Taboola below-article | ✅ Sí |
| CTAs propios (comprar informe, etc.) | ❌ No |
| Banner de suscripción/upgrade | ❌ No |

---

## Preguntas pendientes

- [ ] ¿Aparece en la landing page (`/`) o solo en `/pricing`? (confirmado: landing no es parte de esta tarea)
- ~~¿Necesita email de confirmación específico?~~ → Reutiliza el mail de confirmación de suscripción existente.
