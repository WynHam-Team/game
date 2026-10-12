import { Locale } from "discord.js";

import enUS from "./en/en-US";
import fr from "./fr/fr";
import es from "./es/es";
import it from "./it/it";

/* ─── Locale map ─────────────────────────────────────────────────────────────── */

/**
 * Built-in locales keyed by the Discord.js `Locale` enum.
 *
 * @example
 * ```ts
 * // Auto-select the player's locale, fall back to English
 * const locale = locales[interaction.locale] ?? locales[Locale.EnglishUS];
 * ```
 */
export const locales = {
    [Locale.EnglishUS]: enUS,
    [Locale.French]: fr,
    [Locale.SpanishES]: es,
    [Locale.Italian]: it,
} satisfies Partial<Record<Locale, typeof enUS>>;
