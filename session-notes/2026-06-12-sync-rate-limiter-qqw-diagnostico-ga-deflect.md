# Sesión 2026-06-12 — sync rate-limiter qqw + diagnóstico GA/Deflect

Se cerró el port del rate-limiter de sociedad-web-front a qqw y se destrabó una cacería de un bug de Google Analytics que terminó apuntando a Deflect, no al código. Sesión de dos mitades: una de implementación limpia y verificada, otra de diagnóstico iterativo donde la hipótesis fue cambiando a medida que Martín aportaba contexto.

## Qué se hizo

### Rate-limiter qqw-poppins (cerrado, commiteado)
Porté de sociedad-web-front los cambios acumulados desde el align de marzo, excluyendo `item_lookup`:
- `getClientIP` lee `cf-connecting-ip` / `x-deflect-client-ip` antes de `x-real-ip`.
- `getCDNSource()` + tag `via` (DFL/CF/NGX/DIR) hilado por checkRateLimit/checkSubnet/checkAuth, persistido en state JSON y en logs. Cableado en `app.js`.
- Bucket `preview` (120/min) para link-preview + crawlers de IA, fuera de BOT_UA_RE, tag `A=PRV`, exento de soft-block por país.
- Soft-blocks BD/VN/IN.
- Quitado el `console.log` de stats.

Verificado con `node --check` + smoke test. Quedó en el commit `51fe01a "Update rate limiter to sociedad"` (Martín lo commiteó).

### Diagnóstico GA (sociedad.info + qqw)
- **sociedad.info**: GA no registra tráfico porque el tag de GTM (GTM-WLL6VMR5) está comentado en `head.pug`. En git desde `077ce83 "Stripe implementation"` (2026-01-19), colateral no intencional de un commit de Stripe. Confirmado en vivo: ni con consent granted carga gtm.js/gtag.
- **qqw**: el home devuelve **403 con la página de bloqueo de Deflect** (edge eQualit.ie, no el 403 de la app Node). Deflect detectó `webdriver:true` en mi browser automatizado y bloqueó. La caída de GA desde ayer coincide con el deploy de Deflect: las páginas de challenge/bloqueo no llevan el tag de GA, así que esos hits no se cuentan.
- El rate-limiter de Node **no** es el que sirve ese 403, es Deflect. El sync del rate-limiter no es el culpable directo.

## Abierto
- **Confirmar impacto real de Deflect**: revisar tasa de challenge/block en el panel de Deflect desde ayer. Si challengea navegadores normales, aflojar reglas o pasar a cookie-challenge transparente. Verificar config inconsistente entre dominios (a qqw lo bloqueó, a sociedad.info no).
- **Pegar el texto exacto del error de GA en consola de qqw** para descartar que sea un error real de GA en la página servida vs. solo la interstitial de Deflect.
- **sociedad.info GA**: descomentar GTM-WLL6VMR5 en `head.pug` (revertir solo ese bloque de `077ce83`, sin tocar Stripe) o cablear gtag directo. A decisión de Martín.
- **nginx qqw**: alinear con sociedad agregando `cloudflare-real-ip.conf` (hardening: nginx no strippea `cf-connecting-ip`/`x-deflect-client-ip` entrantes, vector de spoofing si pega tráfico directo).
- **PiTrack CORS** (menor): `sociedad.info/track` no responde preflight CORS para los dominios qqw. Opcional.

## Emergió
- Patrón a vigilar: cambios de tracking/ads (GTM, GA, consent) que entran como colateral en commits de otra cosa (Stripe) y solo se notan meses después al deployar. El gap git→deploy enmascara la causa temporal.
