import { DiscordAPIError, HTTPError, RESTJSONErrorCodes, type Message, type MessageComponentInteraction, type ModalSubmitInteraction, type RepliableInteraction } from "discord.js";
import { DiscordAction, WynhamErrorCode, type DiscordCallContext, type GameCallContext, type GameNameType, type WynhamErrorHandler, type WynhamGamesErrorData } from "@/structures/Types";

/** Base message for each code. The detail and the REST context are appended by the error itself. */
const ErrorMessages: Record<WynhamErrorCode, string> = {
    [WynhamErrorCode.ClientMissing]: "A Discord.js Client is required to create a GameManager.",
    [WynhamErrorCode.LocaleNotSupported]: "This locale is not supported.",
    [WynhamErrorCode.InvalidAntiSpamTime]: 'The "antiSpam.time" option must be greater than 0.',
    [WynhamErrorCode.InvalidTurnTimeout]: 'The "turnTimeout" option must be between 15 and 360 seconds.',
    [WynhamErrorCode.InvalidColor]: "Colors must be integers between 0x000000 and 0xffffff.",
    [WynhamErrorCode.InvalidLifeCount]: 'The "lifeCount" option must be an integer between 1 and 9.',
    [WynhamErrorCode.InteractionNotRepliable]: "The interaction is not repliable.",

    [WynhamErrorCode.UnknownChannel]: "The channel the game was played in no longer exists.",
    [WynhamErrorCode.UnknownMessage]: "The game message no longer exists, it was probably deleted.",
    [WynhamErrorCode.UnknownWebhook]: "The interaction webhook no longer exists.",
    [WynhamErrorCode.UnknownInteraction]: "The interaction is unknown to Discord: its 3 second window expired or it was already handled.",
    [WynhamErrorCode.InteractionAlreadyAcknowledged]: "The interaction has already been acknowledged (replied to or deferred).",
    [WynhamErrorCode.InvalidWebhookToken]: "The interaction token expired. An interaction reply can only be edited for 15 minutes.",
    [WynhamErrorCode.ArchivedThread]: "The thread the game was played in is archived or locked.",
    [WynhamErrorCode.MissingAccess]: "The bot cannot access this channel.",
    [WynhamErrorCode.MissingPermissions]: "The bot is missing the permissions required to send or edit the game message.",
    [WynhamErrorCode.CannotSendEmptyMessage]: "Discord refused an empty message payload.",
    [WynhamErrorCode.InvalidFormBody]: "Discord rejected the message payload sent by the library.",
    [WynhamErrorCode.RateLimited]: "The bot is being rate limited by Discord.",
    [WynhamErrorCode.NetworkError]: "The request to Discord failed before getting a response.",
    [WynhamErrorCode.UnexpectedError]: "An unexpected error was thrown while talking to Discord.",
    [WynhamErrorCode.UnknownDiscordError]: "Discord returned an unexpected error.",
};

/** Discord REST error code -> library code. */
const DISCORD_CODES: ReadonlyMap<number, WynhamErrorCode> = new Map([
    [RESTJSONErrorCodes.UnknownChannel, WynhamErrorCode.UnknownChannel],
    [RESTJSONErrorCodes.UnknownMessage, WynhamErrorCode.UnknownMessage],
    [RESTJSONErrorCodes.UnknownWebhook, WynhamErrorCode.UnknownWebhook],
    [RESTJSONErrorCodes.UnknownInteraction, WynhamErrorCode.UnknownInteraction],
    [RESTJSONErrorCodes.InteractionHasAlreadyBeenAcknowledged, WynhamErrorCode.InteractionAlreadyAcknowledged],
    [RESTJSONErrorCodes.InvalidWebhookToken, WynhamErrorCode.InvalidWebhookToken],
    [RESTJSONErrorCodes.InvalidActionOnArchivedThread, WynhamErrorCode.ArchivedThread],
    [RESTJSONErrorCodes.MissingAccess, WynhamErrorCode.MissingAccess],
    [RESTJSONErrorCodes.MissingPermissions, WynhamErrorCode.MissingPermissions],
    [RESTJSONErrorCodes.CannotSendAnEmptyMessage, WynhamErrorCode.CannotSendEmptyMessage],
    [RESTJSONErrorCodes.InvalidFormBodyOrContentType, WynhamErrorCode.InvalidFormBody],
]);

/**
 * Failures the library can do nothing about: the message, the channel or the
 * interaction token is gone, so the game just stops instead of throwing.
 */
const RECOVERABLE_CODES: ReadonlySet<WynhamErrorCode> = new Set([
    WynhamErrorCode.UnknownChannel,
    WynhamErrorCode.UnknownMessage,
    WynhamErrorCode.UnknownWebhook,
    WynhamErrorCode.UnknownInteraction,
    WynhamErrorCode.InteractionAlreadyAcknowledged,
    WynhamErrorCode.InvalidWebhookToken,
    WynhamErrorCode.ArchivedThread,
]);

/**
 * Error thrown by the library. Discord REST failures are re-thrown as this
 * error with a stable {@link WynhamErrorCode}, so `error.code` can be switched
 * on without ever comparing raw Discord numbers.
 */
export class WynhamGamesError extends Error {
    /** Stable library code. Use it instead of parsing the message. */
    public readonly code: WynhamErrorCode;
    /** The Discord.js call that failed, when the error comes from Discord. */
    public readonly action?: DiscordAction | undefined;
    /** The game that was running, when the error comes from a game. */
    public readonly game?: GameNameType | undefined;
    /** Raw Discord error code (`10008`, `50013`, ...). */
    public readonly discordCode?: number | string | undefined;
    /** HTTP status returned by Discord. */
    public readonly status?: number | undefined;
    /** HTTP method of the failed request. */
    public readonly method?: string | undefined;
    /** URL of the failed request. */
    public readonly url?: string | undefined;
    /** `true` when a game can silently give up on this error (message deleted, token expired...). */
    public readonly recoverable: boolean;

    constructor(code: WynhamErrorCode, data: WynhamGamesErrorData = {}) {
        const parts: string[] = [ErrorMessages[code]];
        if (data.detail) parts.push(data.detail);
        if (data.action || data.game) {
            const context: string[] = [];
            if (data.action) context.push(data.action);
            if (data.game) context.push(data.game);
            if (data.discordCode !== undefined) context.push(`Discord ${data.discordCode}`);
            if (data.status !== undefined) context.push(`HTTP ${data.status}`);
            parts.push(`[${context.join(" • ")}]`);
        }

        super(parts.join(" "), data.cause !== undefined ? { cause: data.cause } : undefined);

        this.code = code;
        this.action = data.action;
        this.game = data.game;
        this.discordCode = data.discordCode;
        this.status = data.status;
        this.method = data.method;
        this.url = data.url;
        this.recoverable = data.recoverable ?? RECOVERABLE_CODES.has(code);

        Error.captureStackTrace?.(this, WynhamGamesError);
    }

    public override get name(): string {
        return `WynhamGamesError [${this.code}]`;
    }

    public toJSON() {
        return {
            name: this.name,
            code: this.code,
            message: this.message,
            action: this.action,
            game: this.game,
            discordCode: this.discordCode,
            status: this.status,
            method: this.method,
            url: this.url,
            recoverable: this.recoverable,
        };
    }
}

/** Type guard for errors coming from this library. */
export function isWynhamGamesError(error: unknown): error is WynhamGamesError {
    return error instanceof WynhamGamesError;
}

/** Converts any thrown value into a {@link WynhamGamesError}, keeping the original error as `cause`. */
export function toWynhamError(error: unknown, context: GameCallContext & { action?: DiscordAction | undefined }): WynhamGamesError {
    if (isWynhamGamesError(error)) return error;

    if (error instanceof DiscordAPIError) {
        const code = typeof error.code === "number" ? (DISCORD_CODES.get(error.code) ?? WynhamErrorCode.UnknownDiscordError) : WynhamErrorCode.UnknownDiscordError;

        return new WynhamGamesError(code, {
            detail: code === WynhamErrorCode.UnknownDiscordError ? error.message : undefined,
            action: context.action,
            game: context.game,
            discordCode: error.code,
            status: error.status,
            method: error.method,
            url: error.url,
            cause: error,
        });
    }

    if (error instanceof HTTPError) {
        return new WynhamGamesError(error.status === 429 ? WynhamErrorCode.RateLimited : WynhamErrorCode.NetworkError, {
            detail: error.message,
            action: context.action,
            game: context.game,
            status: error.status,
            method: error.method,
            url: error.url,
            cause: error,
        });
    }

    return new WynhamGamesError(WynhamErrorCode.UnexpectedError, {
        detail: error instanceof Error ? error.message : String(error),
        action: context.action,
        game: context.game,
        cause: error,
    });
}

/**
 * Runs a Discord.js call and normalises its failures.
 *
 * - Resolves with the call result when it succeeds.
 * - Resolves with `null` when the failure is recoverable (the game message was
 *   deleted, the interaction token expired, the thread was archived...). There is
 *   nothing to do but stop the game.
 * - Throws a {@link WynhamGamesError} otherwise (missing permissions, invalid
 *   payload, rate limit, network error), so the bot developer actually sees it.
 *
 * @example
 * ```ts
 * const message = await safeDiscordCall(() => interaction.editReply(payload), { action: DiscordAction.EditReply, game: GameNameType.Snake });
 * if (!message) return; // the game message is gone, stop here
 * ```
 */
export async function safeDiscordCall<T>(call: () => Promise<T>, context: DiscordCallContext): Promise<T | null> {
    try {
        return await call();
    } catch (error) {
        const wynhamError = toWynhamError(error, context);
        if (wynhamError.recoverable) return null;
        throw wynhamError;
    }
}

let errorHandler: WynhamErrorHandler = error => console.error(`[wynham-games] ${error.name} ${error.message}`);

/**
 * Overrides how the library reports errors raised from detached handlers
 * (component collectors, turn timers). Those cannot be awaited by the bot, so
 * they are logged instead of thrown. Defaults to `console.error`.
 *
 * @example
 * ```ts
 * setErrorHandler(error => logger.error({ code: error.code, discordCode: error.discordCode }, error.message));
 * ```
 */
export function setErrorHandler(handler: WynhamErrorHandler): void {
    errorHandler = handler;
}

/** Reports an error raised from a detached handler. Never throws. */
export function reportError(error: unknown, context: GameCallContext = {}): void {
    const wynhamError = toWynhamError(error, { game: context.game });
    if (wynhamError.recoverable) return;

    try {
        errorHandler(wynhamError);
    } catch {
        /* A broken error handler must never break a game. */
    }
}

/** `interaction.editReply()` guarded by {@link safeDiscordCall}. Resolves to `null` when the message is gone. */
export function safeEdit(interaction: RepliableInteraction, options: Parameters<RepliableInteraction["editReply"]>[0], context: GameCallContext = {}): Promise<Message | null> {
    return safeDiscordCall(() => interaction.editReply(options), { action: DiscordAction.EditReply, game: context.game });
}

/** `interaction.followUp()` guarded by {@link safeDiscordCall}. */
export function safeFollowUp(interaction: RepliableInteraction, options: Parameters<RepliableInteraction["followUp"]>[0], context: GameCallContext = {}): Promise<Message | null> {
    return safeDiscordCall(() => interaction.followUp(options), { action: DiscordAction.FollowUp, game: context.game });
}

/** `interaction.reply()` guarded by {@link safeDiscordCall}. */
export function safeReply(interaction: RepliableInteraction | MessageComponentInteraction, options: Parameters<RepliableInteraction["reply"]>[0], context: GameCallContext = {}) {
    return safeDiscordCall(() => interaction.reply(options), { action: DiscordAction.Reply, game: context.game });
}

/**
 * Fire-and-forget ephemeral reply: never throws and never rejects.
 *
 * Collector filters are synchronous, so a rejected reply there would become an
 * unhandled rejection and take the bot down, and a "not your game" notice is never
 * worth that.
 */
export function safeNotify(interaction: RepliableInteraction | MessageComponentInteraction, options: Parameters<RepliableInteraction["reply"]>[0], context: GameCallContext = {}): void {
    void safeReply(interaction, options, context).catch(() => null);
}

/** `message.edit()` guarded by {@link safeDiscordCall}. */
export function safeMessageEdit(message: Message, options: Parameters<Message["edit"]>[0], context: GameCallContext = {}): Promise<Message | null> {
    return safeDiscordCall(() => message.edit(options), { action: DiscordAction.EditMessage, game: context.game });
}

/** `component.update()` guarded by {@link safeDiscordCall}. */
export function safeUpdate(component: MessageComponentInteraction, options: Parameters<MessageComponentInteraction["update"]>[0], context: GameCallContext = {}) {
    return safeDiscordCall(() => component.update(options), { action: DiscordAction.Update, game: context.game });
}

/** `component.deferUpdate()` guarded by {@link safeDiscordCall}. */
export function safeDeferUpdate(component: MessageComponentInteraction | ModalSubmitInteraction, context: GameCallContext = {}) {
    return safeDiscordCall(() => component.deferUpdate(), { action: DiscordAction.DeferUpdate, game: context.game });
}
