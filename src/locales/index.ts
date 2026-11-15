import { Locale } from "discord.js";
import type { GameLocale } from "@/structures/Types";

import enUS from "./en-US";
import fr from "./fr";
import es from "./es";
import it from "./it";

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
} satisfies Partial<Record<Locale, GameLocale>>;
