export type * from "./types";
import { Locale } from "discord.js";

export { default as enUS } from "./en-US";
export { default as fr } from "./fr";
export { default as es } from "./es";
export { default as it } from "./it";

import enUS from "./en-US";
import fr from "./fr";
import es from "./es";
import it from "./it";

/**
 * Built-in locales keyed by the Discord.js `Locale` enum.
 *
 * @example
 * ```ts
 * // Auto-select the player's locale, fall back to English
 * const locale = locales[interaction.locale] ?? locales[Locale.EnglishUS];
 * ```
 */
export const locales: Partial<Record<Locale, typeof enUS>> = {
    [Locale.EnglishUS]: enUS,
    [Locale.French]: fr,
    [Locale.SpanishES]: es,
    [Locale.Italian]: it,
};

export { Locale };
