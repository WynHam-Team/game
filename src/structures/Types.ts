import type { Locale, RepliableInteraction, User } from "discord.js";
import type { WynHamLocales, InviteLocale, DifficultyLocale, ManagerLocale, TicTacToeLocale, Connect4Locale, RPSLocale, HangmanLocale } from "@/locales";

export interface GameManagerOptions {
    /** Enable antispam — prevents the same user from starting two games within 15 minutes. Default: `true`. */
    antiSpam: {
        enable: boolean;
        time: number;
    };
    /**
     * Default Discord locale for all games created by this manager.
     * Individual game options can override this. Accepts `Locale.French`, `interaction.guildLocale`, etc.
     * Default: `Locale.EnglishUS`.
     */
    locale?: Locale;
}

export interface IGame {
    launch(interaction: RepliableInteraction | null): Promise<void>;
}

export enum GameNameType {
    Connect4 = "Connect4",
    RPS = "RPS",
    TicTacToe = "TicTacToe",
    Hangman = "Hangman",
}

export enum BotDifficulty {
    Easy = "easy",
    Normal = "normal",
    Hard = "hard",
    Impossible = "impossible",
}

export enum InviteResult {
    Accepted = "accepted",
    Declined = "declined",
    Timeout = "timeout",
}

export enum Choice {
    Rock = "rock",
    Paper = "paper",
    Scissors = "scissors",
}

export interface Connect4Options {
    /** Array of the 2 players. */
    players: [User, User];
    /** Max turn duration in seconds. Default: `30` seconds. */
    turnTimeout?: number;
    /** Bot difficulty — only used if player 2 is a bot. Default: `Hard`. */
    difficulty?: BotDifficulty;
    /** Discord locale for all in-game strings. Accepts `interaction.locale` or `Locale.French` etc. Default: `Locale.EnglishUS`. */
    locale?: Locale;
    /** Theme settings. */
    theme?: {
        /** Colors for the game board. */
        colors?: {
            /** Color during the game. Default: `0x5865f2` */
            play?: number;
            /** Color when a player wins. Default: `0xffd700` */
            win?: number;
            /** Color on draw or timeout. Default: `0x808080` */
            draw?: number;
        };
        /** Emojis for the game board. */
        emojis?: {
            /** Player 1 pieces. Default: `🔴` */
            player1?: string;
            /** Player 2 pieces. Default: `🟡` */
            player2?: string;
            /** Empty cells. Default: `⬛` */
            empty?: string;
            /** Winning combination pieces. Default: `⚪` */
            win?: string;
        };
        /** Column input mode. `"buttons"` (default) or `"select"` dropdown. */
        inputType?: "buttons" | "select";
    };
    /** Language settings. */
    lang?: {
        /** Title displayed on the game board. Default: `"Connect Four"` */
        title?: string;
        /** Title displayed in the invite message. Default: `"Connect Four Challenge"` */
        inviteTitle?: string;
    };
}

export interface RPSOptions {
    /** Array of the 2 players. */
    players: [User, User];
    /** Max turn duration in seconds. Default: `30` seconds. */
    turnTimeout?: number;
    /** Bot difficulty — only used if player 2 is a bot. Default: `Hard`. */
    difficulty?: BotDifficulty;
    /** Discord locale for all in-game strings. Accepts `interaction.locale` or `Locale.French` etc. Default: `Locale.EnglishUS`. */
    locale?: Locale;
    /** Theme settings. */
    theme?: {
        colors?: {
            /** Color during the game. Default: `0x5865f2` */
            play?: number;
            /** Color when a player wins. Default: `0xffd700` */
            win?: number;
            /** Color on tie or timeout. Default: `0x808080` */
            draw?: number;
        };
        emojis?: {
            /** Default: `✊` */
            rock?: string;
            /** Default: `🤚` */
            paper?: string;
            /** Default: `✌️` */
            scissors?: string;
        };
        /** Input mode. "buttons" (default) or "select" dropdown. */
        inputType?: "buttons" | "select";
    };
    lang?: {
        /** Title displayed on the game board. Default: `"Rock Paper Scissors"` */
        title?: string;
        /** Title displayed in the invite message. Default: `"Rock Paper Scissors Challenge"` */
        inviteTitle?: string;
    };
}

export interface TicTacToeOptions {
    /** Array of the 2 players. */
    players: [User, User];
    /** Max turn duration in seconds. Default: `30` seconds. */
    turnTimeout?: number;
    /** Bot difficulty — only used if player 2 is a bot. Default: `Hard`. */
    difficulty?: BotDifficulty;
    /** Discord locale for all in-game strings. Accepts `interaction.locale` or `Locale.French` etc. Default: `Locale.EnglishUS`. */
    locale?: Locale;
    /** Theme settings. */
    theme?: {
        colors?: {
            /** Color during the game. Default: `0x5865f2` */
            play?: number;
            /** Color when a player wins. Default: `0xffd700` */
            win?: number;
            /** Color on draw or timeout. Default: `0x808080` */
            draw?: number;
        };
        emojis?: {
            /** Player 1 pieces. Default: `❌` */
            player1?: string;
            /** Player 2 pieces. Default: `⭕` */
            player2?: string;
            /** Empty cells. Default: `⬜` */
            empty?: string;
        };
    };
    lang?: {
        /** Title displayed on the game board. Default: `"Tic-Tac-Toe"` */
        title?: string;
        /** Title displayed in the invite message. Default: `"Tic-Tac-Toe Challenge"` */
        inviteTitle?: string;
    };
}

export interface HangmanOptions {
    /** Array of the 2 players. */
    players: [User, User];
    /** Max turn duration in seconds. Default: `30` seconds. */
    turnTimeout?: number;
    /** Number of lives. Default: `6`. */
    lifeCount?: 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;
    /** Discord locale for all in-game strings and the word list. Overrides the GameManager locale. Default: `Locale.EnglishUS`. */
    locale?: Locale;
    /** Theme settings. */
    theme?: {
        colors?: {
            /** Color during the game. Default: `0x5865f2` */
            play?: number;
            /** Color on win. Default: `0xffd700` */
            win?: number;
            /** Color on loss or timeout. Default: `0x808080` */
            lose?: number;
        };
    };
    lang?: {
        /** Title displayed on the game board. Default: `"Hangman"` */
        title?: string;
        /** Title displayed in the invite message. Default: `"Hangman Challenge"` */
        inviteTitle?: string;
    };
}

export type { InviteLocale, DifficultyLocale, ManagerLocale, TicTacToeLocale, Connect4Locale, RPSLocale, HangmanLocale };

export type GameOptionsType = Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions;

/** Minimal structural interface for what game classes need from the manager. */
export interface GameManagerType {
    readonly cooldowns: {
        add(key: string, time: number): void;
        delete(key: string): void;
        replace(key: string, time: number): void;
        reset(key: string, time: number): void;
        see(key: string, time: number): number;
    };
    readonly options: GameManagerOptions;
}

/** Union of all built-in locale types — hovering in your IDE shows the actual translated strings. */
export type GameLocale = WynHamLocales;
