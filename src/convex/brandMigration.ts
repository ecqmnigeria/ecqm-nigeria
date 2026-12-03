/**
 * Brand migration for admin-saved email templates.
 *
 * `loadEmailTemplate` prefers a row the admin saved over the built-in
 * Pro-Code Solutions template, so a template saved before the rebrand would keep
 * sending ECQM copy (and pointing at the old support inbox) even though every
 * built-in template now carries the new brand. These helpers rewrite such a
 * saved subject/body onto the current brand; `notifications.migrateEmailTemplateBrands`
 * applies the same rule to the stored rows.
 *
 * Pure module (no Node imports, no Convex imports) so the query runtime, the
 * "use node" delivery runtime and migrations can all share one rule set.
 */

import { BRAND_NAME, SUPPORT_EMAIL } from "./emailConfig";

/**
 * Phrase rewrites, longest first. Every pattern is case-insensitive and
 * anchored on word boundaries so prose is rewritten without touching code:
 * `ecqm-card` CSS classes and the `MTNBrighterSans` font family are left
 * alone, because the bare-wordmark rule below is case-SENSITIVE.
 */
const PHRASE_REWRITES: Array<[RegExp, string]> = [
  // Old product names, full phrase first so a shorter rule can't pre-empt them.
  [/\bECQM\s+Nigeria\s+EV\s+Charging\s+System\b/gi, `${BRAND_NAME} System`],
  [/\bECQM\s+Nigeria\s+EV\s+Charging\s+Team\b/gi, `${BRAND_NAME} Team`],
  [/\bECQM\s+Nigeria\s+EV\s+Charging\b/gi, BRAND_NAME],
  [/\bECQM\s+Nigeria\s+Queue\s+Manager\b/gi, `${BRAND_NAME} System`],
  [/\bECQM\s+EV\s+Charging\s+System\b/gi, `${BRAND_NAME} System`],
  [/\bECQM\s+EV\s+Charging\s+Team\b/gi, `${BRAND_NAME} Team`],
  [/\bECQM\s+EV\s+Charging\b/gi, BRAND_NAME],
  // The earlier MTN-branded copy the same admin editor could have saved.
  [/\bMTN\s+Nigeria\s+EV\s+Charging\s+System\b/gi, `${BRAND_NAME} System`],
  [/\bMTN\s+Nigeria\s+EV\s+Charging\s+Team\b/gi, `${BRAND_NAME} Team`],
  [/\bMTN\s+Nigeria\s+EV\s+Charging\b/gi, BRAND_NAME],
  [/\bMTN\s+Nigeria\s+Queue\s+Manager\b/gi, `${BRAND_NAME} System`],
  [/\bMTN\s+EV\s+Charging\b/gi, BRAND_NAME],
  // Company-only references ("ECQM Nigeria. All rights reserved.").
  [/\bECQM\s+Nigeria\b/gi, "Pro-Code Solutions"],
  [/\bMTN\s+Nigeria\b/gi, "Pro-Code Solutions"],
  // Old support / reply addresses on saved templates.
  [/\bfacilities@mtn\.com\b/gi, SUPPORT_EMAIL],
  [/\b[A-Za-z0-9._+-]*@ecqm[A-Za-z0-9.-]*/gi, SUPPORT_EMAIL],
];

/**
 * Bare wordmark in the logo (`<text ...>ECQM</text>`). Case-sensitive on
 * purpose: lowercase `ecqm` is only ever an internal CSS class or storage key
 * and must survive untouched. "PCS" is the badge wordmark the new templates use.
 */
const WORDMARK = /\bECQM\b/g;

/** Cheap pre-check: does this text still mention the old brand at all? */
export function hasLegacyBrand(text: string): boolean {
  if (!text) return false;
  return /ecqm/i.test(text) || /mtn\s+nigeria/i.test(text) || /facilities@mtn\.com/i.test(text);
}

/** Rewrite every old-brand reference in a saved subject/body onto the new brand. */
export function rebrandBrandText(text: string): string {
  if (!text) return "";
  let out = text;
  for (const [pattern, replacement] of PHRASE_REWRITES) out = out.replace(pattern, replacement);
  out = out.replace(WORDMARK, "PCS");
  return out;
}
