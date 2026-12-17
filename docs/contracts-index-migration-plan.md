## Contracts index migration plan (sociedad_contracts)

> Copied from `.cursor/plans/contracts-index-migration-6ebe18c2.plan.md` for review.

## Context
- Current code uses OpenSearch index alias `contratos` → `guatecompras_contratos` in `lib/opensearch-client.js`, and the intel pipeline queries it in `lib/intel/context-builder.js` (`querySupplierHistory`, `queryBuyerBias`, `queryBidderHistories`, etc.).
- NPG is currently treated as ambiguous in docs; you clarified **NPG = número de publicación guatecompras**.
- Data reality: `guatecompras_contratos` and the other duplicated contracts index have converged into **`sociedad_contracts`** (alias). `guatecompras_ocds` contains full OCDS structure (bids/awards/etc), but **contracts are duplicated** and should be treated as non-authoritative vs `sociedad_contracts`.

## Goals
- Use **`sociedad_contracts`** as the *only* contracts index.
- Keep using **`guatecompras_ocds`** for tender-level OCDS (bids, awards, parties, items, docs).
- Make the contracts source-of-truth explicit in code + docs.

## Proposed code changes
- Update `lib/opensearch-client.js`
  - Change `indexConfig.contratos` to point to **`sociedad_contracts`** (both development/production).
  - Keep `ocds` mapping to `guatecompras_ocds`.
  - (Optional) Rename alias key from `contratos` → `contracts` for clarity, but this is a larger refactor; keep `contratos` key for minimal risk.
- Add a lightweight OpenSearch schema check + documentation artifact
  - Add a script (e.g. `bin/fetch-opensearch-contracts-survey.js`) similar to the existing items/NPG survey script, to run:
    - `_alias/sociedad_contracts` (confirm alias)
    - `_field_caps?fields=*` on `sociedad_contracts`
  - Save output under `docs/` (e.g. `docs/opensearch-sociedad-contracts-survey.json`) and reference it from `docs/DEPLOYMENT.md` / `CLAUDE.md`.
  - This satisfies “check by calling opensearch and document” without changing runtime behavior.
- Update `lib/intel/context-builder.js`
  - No query logic changes needed if field names match; it will automatically use the new index mapping.
  - Add a short provenance note in the generated context (optional) stating that contract counts/history come from `sociedad_contracts`.
- Update NPG docs/text
  - Update `docs/DATA_DICTIONARY_NPG.md` and the default disclaimer string in `lib/intel/context-builder.js` to reflect: **NPG = número de publicación Guatecompras**, while still keeping the “field meaning must be validated” warning.

## Decision point (research first)
- **OCDS `contracts` duplication policy**
  - Inventory current usage of `tenderData.contracts` across:
    - `lib/intel/context-builder.js`
    - `lib/intel/documents.js`
    - legacy `lib/pdf-report-generator.js`
  - Decide later (based on data quality) whether to:
    - A) ignore `tenderData.contracts` completely and always join contracts via `sociedad_contracts` when needed, or
    - B) keep OCDS `contracts` only for document URLs/metadata but treat amounts/status as non-authoritative.

## Validation
- Run existing tests (`npm test`).
- Run the new OpenSearch contracts survey script in staging/prod with real `OPENSEARCH_URI` and store the output in `docs/`.

## Rollout
- Deploy mapping change (index alias in `lib/opensearch-client.js`) and docs.
- Monitor intel report generation logs for contract queries (`[CONTEXT]`) to confirm no field-mapping errors.

