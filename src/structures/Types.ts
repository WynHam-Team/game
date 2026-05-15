import { Message, User } from "discord.js";

export interface GameManagerOptions {
    antispam?: boolean;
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

export interface IGame {
    launch(message: Message | null): Promise<void>;
}

export type InviteResult = "accepted" | "declined" | "timeout";

export type Choice = "rock" | "paper" | "scissors";

export interface Connect4Theme {
    colors?: {
        play?: number;
        win?: number;
        draw?: number;
    };
    emojis?: {
        player1?: string;
        player2?: string;
        empty?: string;
        win?: string;
    };
    inputType?: "buttons" | "select";
}

export interface Connect4Options {
    player1: User;
    player2: User;
    theme?: Connect4Theme;
    /** Durée max par tour en secondes. Défaut : `30`. */
    turnTimeout?: number;
    lang?: {
        title?: string;
        inviteTitle?: string;
    }
}

export interface RPSTheme {
    colors?: {
        play?: number;
        win?: number;
        draw?: number;
    };
    emojis?: {
        rock?: string;
        paper?: string;
        scissors?: string;
    };
}

export interface RPSOptions {
    player1: User;
    player2: User;
    theme?: RPSTheme;
    lang?: {
        title?: string;
        inviteTitle?: string;
    }
}

export interface TicTacToeTheme {
    colors?: {
        play?: number;
        win?: number;
        draw?: number;
    };
    emojis?: {
        player1?: string;
        player2?: string;
        empty?: string;
    };
    title?: string;
    inviteTitle?: string;
}

export interface TicTacToeOptions {
    player1: User;
    player2: User;
    theme?: TicTacToeTheme;
    difficulty?: BotDifficulty;
}

export interface HangmanTheme {
    colors?: {
        play?: number;
        win?: number;
        lose?: number;
    };
}

export interface HangmanOptions {
    player: [User, User];
    turnTimeout?: number;
    theme?: HangmanTheme;
    lang?: {
        title?: string;
        inviteTitle?: string;
    }
}
