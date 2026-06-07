import { Locale } from "discord.js";

import enUS from "./en-US";
import fr from "./fr";
import es from "./es";
import it from "./it";

// ─── Locale interfaces ────────────────────────────────────────────────────────

export interface InviteLocale {
    question: (mention: string) => string;
    notYourChallenge: string;
    timeout: (username: string) => string;
    declined: (username: string) => string;
    accept: string;
    decline: string;
}

export interface DifficultyLocale {
    title: string;
    selectPrompt: string;
    notYourChoice: string;
    expired: string;
    starting: (label: string) => string;
    easy: string;
    normal: string;
    hard: string;
    impossible: string;
}

export interface ManagerLocale {
    alreadyPlaying: (time: number) => string;
    selfPlay: string;
    cantPlayWithBot: string;
}

export interface TicTacToeLocale {
    title: string;
    inviteTitle: string;
    turn: (emoji: string, username: string) => string;
    win: (emoji: string, username: string) => string;
    draw: string;
    timeout: string;
    cellTaken: string;
    notYourTurn: string;
    notYourGame: string;
}

export interface Connect4Locale {
    title: string;
    inviteTitle: string;
    column: (n: number) => string;
    choosePlaceholder: string;
    firstTurn: (emoji: string, username: string, timestamp: string) => string;
    turn: (emoji: string, username: string, timestamp: string) => string;
    turnTimeout: (emoji: string, username: string, timestamp: string) => string;
    win: (emoji: string, username: string) => string;
    draw: string;
    timeout: string;
    cancelledBothMissed: string;
    notYourTurn: string;
    columnFull: string;
    notYourGame: string;
}

export interface RPSLocale {
    title: string;
    inviteTitle: string;
    rock: string;
    paper: string;
    scissors: string;
    makeChoice: string;
    notYourGame: string;
    alreadyChose: string;
    chose: (emoji: string, label: string) => string;
    waiting: (username: string) => string;
    tie: (reveal: string) => string;
    win: (username: string, reveal: string) => string;
    defaultWin: (username: string) => string;
    timeout: string;
}

export interface HangmanLocale {
    title: string;
    inviteTitle: string;
    words: readonly string[];
    notYourTurn: string;
    notYourGame: string;
    alreadyGuessed: (letter: string) => string;
    alreadyGuessedWord: (word: string) => string;
    win: (username: string, word: string) => string;
    lose: (word: string) => string;
    turn: (username: string) => string;
    firstTurn: (username: string) => string;
    wrongLetters: (letters: string) => string;
    noWrongLetters: string;
    menuLettersAM: string;
    menuLettersNZ: string;
    guessButton: string;
    modalTitle: string;
    modalLabel: string;
    timeout: (word: string) => string;
}

export interface SnakeLocale {
    title: string;
    start: string;
    score: (score: number) => string;
    gameOver: (score: number) => string;
    quit: (score: number) => string;
    win: (score: number) => string;
    timeout: (score: number) => string;
    notYourGame: string;
}

// ─── Locale map ───────────────────────────────────────────────────────────────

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

/** Union of all built-in locale types — hovering in your IDE shows the actual translated strings. */
export type WynHamLocales = typeof enUS | typeof fr | typeof es | typeof it;

export { Locale };
