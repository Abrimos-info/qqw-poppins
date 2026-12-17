# Routing System Analysis

## How Routes Are Handled

### Route Creation Process

Routes are created in `routes/index.js` using the `createMultiLangRoutes` function:

```javascript
function createMultiLangRoutes(es, en, callback, method) {
    // 1. Creates redirect route WITHOUT language prefix
    router.get(es, lib.redirectToLanguage(es, en));
    
    // 2. Creates actual handler routes WITH language prefix
    if (method == "post") {
        router.post('/:lang'+es, callback);
        router.post('/:lang'+en, callback);
    } else {
        router.get('/:lang'+es, callback);
        router.get('/:lang'+en, callback);
    }
}
```

### Route Flow Example

For route `{ es: "inicio", en: "home", view: "homePage" }`:

1. **Redirect Route**: `/inicio` → calls `redirectToLanguage("/inicio", "/home")`
   - Detects language from config or defaults to "es"
   - Redirects to `/es/inicio` or `/en/home`

2. **Handler Route**: `/:lang/inicio` → calls `lib.homePage()`
   - Matches `/es/inicio` or `/en/home`
   - Renders the actual page

## Active Routes

### Main Routes (from `lib/const.js:qqw_routes`)

| Spanish Path | English Path | Handler | Type |
|-------------|-------------|---------|------|
| `/es/inicio` | `/en/home` | `homePage` | Home page |
| `/es/buscador` | `/en/search` | `searchPage2020` | Search page |
| `/es/personas/:id` | `/en/persons/:id` | `entityPage` | Person profile |
| `/es/instituciones-publicas/:id` | `/en/institutions/:id` | `entityPage` | Institution profile |
| `/es/empresas/:id` | `/en/companies/:id` | `entityPage` | Company profile |
| `/es/regiones/:id` | `/en/areas/:id` | `entityPage` | Area/Country profile |
| `/es/contratos/:id` | `/en/contracts/:id` | `entityPage` | Contract page |
| `/es/expediente/:id` | `/en/record/:id` | `entityPage` | Record page |
| `/es/entidades-y-fuentes` | `/en/entities-and-sources` | `sourcesPage` | Sources page |
| `/es/productos/:id` | `/en/products/:id` | `entityPage` | Product page |

### Static Pages

| Spanish Path | English Path | Handler | Template |
|-------------|-------------|---------|----------|
| `/es/sobre-qqw` | `/en/about-qqw` | `staticPage` | `about` |
| `/es/herramientas` | `/en/tools` | `staticPage` | `apis` |
| `/es/investigaciones` | `/en/research` | `staticPage` | `investigations` |
| `/es/manual` | `/en/manual` | `staticPage` | `manual` |
| `/es/aliados` | `/en/allies` | `staticPage` | `partners` |
| `/es/privacidad` | `/en/privacy` | `staticPage` | `privacy` |
| `/es/licencia` | `/en/license` | `staticPage` | `license` |
| `/es/contacto` | `/en/contact` | `staticPage` | `contact` |

### Special Routes

| Spanish Path | English Path | Handler | Notes |
|-------------|-------------|---------|-------|
| `/es/todos-los-contratos` | `/en/todos-los-contratos` | `staticPage` | Todos los contratos |
| `/es/mujeres-en-la-bolsa` | `/en/mujeres-en-la-bolsa` | `staticPage` | Women in stock exchange |
| `/es/salud` | `/en/salud` | `staticPage` | Health page |
| `/es/salud-estados` | `/en/salud-estados` | `staticPage` | Health states |
| `/es/configuracion` | `/en/settings` | `reloadSettingsView` | Settings reload |

### Legacy Redirect Routes

These routes redirect to the new language-prefixed routes:

- `/personas` → `/es/buscador/?collection=persons&` or `/en/search/?collection=persons&`
- `/contratos` → `/es/buscador/?collection=contracts&` or `/en/search/?collection=contracts&`
- `/empresas` → `/es/buscador/?collection=companies&` or `/en/search/?collection=companies&`
- `/instituciones-publicas` → `/es/buscador/?collection=institutions&subtipo-entidad=dependencia&`
- `/unidades-compradoras` → `/es/buscador/?collection=institutions&subtipo-entidad=unidad-compradora&`
- `/paises` → `/es/buscador/?collection=countries&`

### Root Route

- `/` → calls `redirectToSite()`
  - Checks hostname for site-specific redirects (from `qqw_sites` constant)
  - Defaults to `redirectToLanguage("/inicio", "/home")`
  - Redirects to `/es/inicio` or `/en/home`

## Why 404 Errors Occur

### Potential Issues

1. **Language Detection Failure**
   - `redirectToLanguage` tries to get language from:
     - `req.params.lang` (undefined on redirect routes)
     - `app.locals.general.current_lang[0][helpers.env()]` (from CSV config)
     - Defaults to `"es"` if config missing
   
   **Problem**: If CSV config didn't load, `app.locals.general` might be empty, causing redirect logic to fail.

2. **Route Registration Timing**
   - Routes are registered in `initApp` callback
   - If `loadSettings` fails or takes too long, routes might not be registered
   - Server starts listening before routes are fully registered

3. **Missing Configuration Dependencies**
   - Some routes depend on `app.locals.general` configuration
   - If CSV configs failed to load, routes might not work correctly
   - Views might fail to render without proper config

4. **Route Pattern Mismatch**
   - Routes require `:lang` parameter (e.g., `/es/inicio`, not `/inicio`)
   - Direct access to `/inicio` should redirect, but if redirect fails, you get 404
   - Must use language prefix: `/es/...` or `/en/...`

## Route Testing

### Expected Behavior

1. **Root Access**: `GET /`
   - Should redirect to `/es/inicio` or `/en/home`
   - Based on `redirectToSite()` logic

2. **Language Redirect**: `GET /inicio`
   - Should redirect to `/es/inicio` (default) or `/en/home`
   - Based on `redirectToLanguage()` logic

3. **Direct Language Route**: `GET /es/inicio`
   - Should render home page
   - Calls `lib.homePage()`

### Debugging Steps

1. Check if routes are registered:
   ```javascript
   // In app.js, after initApp callback
   console.log("Registered routes:", app._router.stack.map(r => r.route?.path));
   ```

2. Check language detection:
   ```javascript
   // In redirectToLanguage
   console.log("current_lang:", current_lang);
   console.log("app.locals.general:", app.locals.general);
   ```

3. Check if initApp completed:
   - Look for "App started, server listening" in logs
   - This confirms routes were registered

## Route Registration Order

1. **App loads** (`app.js`)
   - Express app created
   - `lib.loadSettings(app, initApp)` called

2. **Settings load** (`lib/lib.js:loadSettings`)
   - CSV configs loaded
   - Sources API called
   - Toloco files read
   - Feed loaded

3. **initApp callback** (`app.js:initApp`)
   - Handlebars configured
   - Middleware registered
   - **Routes registered** (`app.use('/', indexRouter)`)
   - Error handlers registered

4. **Server starts** (`bin/www`)
   - Server listens on port
   - Routes are now active

## Key Files

- **Route Definitions**: `lib/const.js:qqw_routes` (line 886)
- **Route Creation**: `routes/index.js`
- **Route Handlers**: `lib/lib.js` (homePage, searchPage2020, entityPage, etc.)
- **Redirect Logic**: `lib/lib.js` (redirectToSite, redirectToLanguage, redirectToSearch)

## Common Issues and Solutions

### Issue: All routes return 404

**Possible Causes:**
1. `initApp` callback never executed (settings loading failed)
2. Routes not registered before server started listening
3. Language detection failing in redirects

**Check:**
- Look for "App started, server listening" in logs
- Verify CSV configs loaded successfully
- Test direct language routes: `/es/inicio` instead of `/inicio`

### Issue: Redirects fail

**Possible Causes:**
1. `app.locals.general.current_lang` is undefined
2. `helpers.env()` returns unexpected value
3. Redirect logic throws error

**Check:**
- Verify CSV config loaded: `app.locals.general` should have data
- Check environment: `helpers.env()` should return "staging" or "production"
- Look for redirect errors in logs

### Issue: Routes work but pages don't render

**Possible Causes:**
1. Missing view templates
2. Missing configuration data in `app.locals`
3. API calls failing

**Check:**
- Verify view files exist in `views/` directory
- Check `app.locals` has required data
- Test API connectivity




