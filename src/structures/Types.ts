import type { ButtonStyle, Locale, User } from "discord.js";
import type { WynhamGamesError } from "@/structures/Errors";
import type { WynHamLocales } from "@/locales";
export * from "@/locales";

// ─── Manager & games ──────────────────────────────────────────────────────────

export interface GameManagerOptions {
    /** Enable antispam — prevents the same user from starting two games within 15 minutes. Default: `true`. time in ms default: 5_000 */
    antiSpam?: {
        enable?: boolean;
        time?: number;
    };
    /**
     * Default Discord locale for all games created by this manager.
     * Individual game options can override this. Accepts `Locale.French`, `interaction.guildLocale`, etc.
     * Default: `Locale.EnglishUS`.
     */
    locale?: Locale;
}

export interface IGame {
    launch(): Promise<void>;
}

export enum GameNameType {
    Connect4 = "Connect4",
    RPS = "RPS",
    TicTacToe = "TicTacToe",
    Hangman = "Hangman",
    Snake = "Snake",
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

export enum InputType {
    SelectMenu = "select",
    Buttons = "buttons",
}

// ─── Game options ─────────────────────────────────────────────────────────────

export interface Connect4Options {
    /** Array of the 2 players. */
    players: [User, User];
    /** Max time (in seconds) a player has to take their turn before the game ends. Default: `30` seconds. */
    turnTimeout?: number;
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
        /** Column input mode. `InputType.Buttons` (default) or `InputType.SelectMenu` dropdown. */
        inputType?: InputType;
        /** Type of button style to use for the input buttons. Default: `ButtonStyle.Primary` */
        buttonStyle?: ButtonStyle.Danger | ButtonStyle.Primary | ButtonStyle.Secondary | ButtonStyle.Success;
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
    /** Max time (in seconds) a player has to make their choice before the game ends. Default: `30` seconds. */
    turnTimeout?: number;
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
    /** Max time (in seconds) a player has to take their turn before the game ends. Default: `30` seconds. */
    turnTimeout?: number;
    /**
     * Bot difficulty — only used if player 2 is a bot.
     * - `Easy` — always random.
     * - `Normal` — plays optimally ~50% of the time, otherwise random.
     * - `Hard` — plays optimally ~80% of the time.
     * - `Impossible` — always optimal (unbeatable).
     *
     * Default: `Hard`.
     */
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
    /** Max time (in seconds) a player has to take their turn before the game ends. Default: `30` seconds. */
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

export interface SnakeOptions {
    /** The player. Snake is a single-player game, so only one user is required. */
    player: User;
    /** Max time (in seconds) the player can stay idle between two moves before the game ends. Default: `30` seconds. */
    turnTimeout?: number;
    /** Board width (number of cells). Clamped between `5` and `12`. Default: `10`. */
    boardWidth?: number;
    /** Board height (number of cells). Clamped between `5` and `12`. Default: `10`. */
    boardHeight?: number;
    /** Discord locale for all in-game strings. Accepts `interaction.locale` or `Locale.French` etc. Default: `Locale.EnglishUS`. */
    locale?: Locale;
    /** Theme settings. */
    theme?: {
        colors?: {
            /** Color during the game. Default: `0x5865f2` */
            play?: number;
            /** Color when the board is fully filled (win). Default: `0xffd700` */
            win?: number;
            /** Color on game over or timeout. Default: `0x808080` */
            lose?: number;
        };
        emojis?: {
            /** Snake head. Default: `🟢` */
            head?: string;
            /** Snake body. Default: `🟩` */
            body?: string;
            /** Food. Default: `🍎` */
            food?: string;
            /** Empty cells. Default: `⬛` */
            empty?: string;
        };
    };
    lang?: {
        /** Title displayed on the game board. Default: `"Snake"` */
        title?: string;
    };
}

export type GameOptionsType = Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions | SnakeOptions;

/** Minimal structural interface for what game classes need from the manager. */
export interface GameManagerType {
    readonly cooldowns: {
        add(key: string, time: number): void;
        delete(key: string): void;
        replace(key: string, time: number): void;
        reset(key: string, time: number): void;
        see(key: string): number;
    };
    readonly options: GameManagerOptions;
}

/** Union of all built-in locale types — hovering in your IDE shows the actual translated strings. */
export type GameLocale = WynHamLocales;

// ─── Errors ───────────────────────────────────────────────────────────────────

/** Every error the library can throw, identified by a stable string code. */
export enum WynhamErrorCode {
    // --- Configuration / validation, thrown before anything is sent to Discord ---
    ClientMissing = "ClientMissing",
    LocaleNotSupported = "LocaleNotSupported",
    InvalidAntiSpamTime = "InvalidAntiSpamTime",
    InvalidTurnTimeout = "InvalidTurnTimeout",
    InvalidLifeCount = "InvalidLifeCount",
    InteractionNotRepliable = "InteractionNotRepliable",

    // --- Discord REST failures, mapped from `DiscordAPIError` ---
    UnknownChannel = "UnknownChannel",
    UnknownMessage = "UnknownMessage",
    UnknownWebhook = "UnknownWebhook",
    UnknownInteraction = "UnknownInteraction",
    InteractionAlreadyAcknowledged = "InteractionAlreadyAcknowledged",
    InvalidWebhookToken = "InvalidWebhookToken",
    ArchivedThread = "ArchivedThread",
    MissingAccess = "MissingAccess",
    MissingPermissions = "MissingPermissions",
    CannotSendEmptyMessage = "CannotSendEmptyMessage",
    InvalidFormBody = "InvalidFormBody",
    RateLimited = "RateLimited",
    NetworkError = "NetworkError",
    UnexpectedError = "UnexpectedError",
    UnknownDiscordError = "UnknownDiscordError",
}

/** The Discord.js call the library was making when the error happened. */
export enum DiscordAction {
    EditReply = "editReply",
    FollowUp = "followUp",
    Reply = "reply",
    Update = "update",
    DeferUpdate = "deferUpdate",
    EditMessage = "message.edit",
}

export interface WynhamGamesErrorData {
    /** Extra context appended to the base message, e.g. `(received: 400)`. */
    detail?: string | undefined;
    /** The Discord.js call that failed. */
    action?: DiscordAction | undefined;
    /** The game that was running. */
    game?: GameNameType | undefined;
    /** Raw Discord error code (`10008`, `50013`, ...). */
    discordCode?: number | string | undefined;
    /** HTTP status of the failed request. */
    status?: number | undefined;
    /** HTTP method of the failed request. */
    method?: string | undefined;
    /** URL of the failed request. */
    url?: string | undefined;
    /** Whether the game can silently give up on this error. Defaults to the code's own behaviour. */
    recoverable?: boolean | undefined;
    /** The original error. */
    cause?: unknown;
}

/** Context passed by the games to every guarded Discord call. */
export interface GameCallContext {
    /** The game that triggered the call. */
    game?: GameNameType | undefined;
}

/** Full context of a guarded Discord call. */
export interface DiscordCallContext extends GameCallContext {
    /** The Discord.js call being made. */
    action: DiscordAction;
}

/** Handler called for errors raised outside of any call the bot developer can `await`. */
export type WynhamErrorHandler = (error: WynhamGamesError) => void;
