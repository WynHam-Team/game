import { BotDifficulty, GameNameType, WynhamErrorCode, type DifficultyLocale, type GameLocale, type GameOptionsType, type InviteLocale } from "@/structures/Types";
import { locales } from "@/locales";

import {
    User,
    MessageFlags,
    ComponentType,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    Colors,
    RepliableInteraction,
    Locale,
} from "discord.js";
import { LRUCache } from "lru-cache";
import type { GameManager } from "@/structures/GameManager";
import { safeDeferUpdate, safeEdit, safeFollowUp, safeMessageEdit, safeNotify, safeUpdate, WynhamGamesError } from "@/structures/Errors";

const MENU_TIMEOUT = 45_000;

/** Invite sent to the challenged player before a two-player game. `interaction` must already be deferred. */
export class MenuWaitPlayer {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly title: string;
    private readonly locale: InviteLocale;
    private readonly cooldownKey: string;

    constructor(manager: GameManager, interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], title: string, locale: InviteLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = players;
        this.title = title;
        this.locale = locale;
        this.cooldownKey = `${players[0].id}-${players[1].id}-${gameName}`;
    }

    /** Sends the invite and resolves to the interaction the game must edit, or `null` if it was not accepted. */
    async ask(): Promise<RepliableInteraction | null> {
        const challenged = this.players[1];

        const response = await safeFollowUp(this.interaction, {
            components: [this.buildContainer(this.locale.question(`<@${challenged.id}>`), Colors.Green)],
            flags: MessageFlags.IsComponentsV2,
        });
        /* The channel or the interaction token is gone: nothing to wait for. */
        if (!response) return null;

        this.manager.cooldowns.add(this.cooldownKey, MENU_TIMEOUT);

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: MENU_TIMEOUT,
                filter: b => {
                    if (b.user.id === challenged.id) return true;
                    safeNotify(b, {
                        embeds: [{ description: this.locale.notYourChallenge, color: Colors.Red }],
                        flags: MessageFlags.Ephemeral,
                    });
                    return false;
                },
            })
            .catch(() => null);

        if (!btn) {
            await safeEdit(this.interaction, { components: [this.buildContainer(this.locale.timeout(challenged.username), Colors.Red, true)], message: response });
            this.manager.cooldowns.delete(this.cooldownKey);
            return null;
        }

        if (btn.customId === "invite_decline") {
            await safeUpdate(btn, { components: [this.buildContainer(this.locale.declined(challenged.username), Colors.Red, true)] });
            this.manager.cooldowns.delete(this.cooldownKey);
            return null;
        }

        return (await safeDeferUpdate(btn)) ? btn : this.interaction;
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [challenger, challenged] = this.players;
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ⚔️ ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`🔴 **${challenger.username}** challenges 🟡 **${challenged.username}**!\n\n${status}`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder().setCustomId("invite_accept").setLabel(this.locale.accept).setEmoji("✅").setStyle(ButtonStyle.Success).setDisabled(disabled),
                    new ButtonBuilder().setCustomId("invite_decline").setLabel(this.locale.decline).setEmoji("❌").setStyle(ButtonStyle.Danger).setDisabled(disabled)
                )
            );
    }
}

const DIFFICULTY_BUTTONS = [
    { id: "diff_easy", emoji: "😴", style: ButtonStyle.Success, value: BotDifficulty.Easy, key: "easy" },
    { id: "diff_normal", emoji: "😐", style: ButtonStyle.Primary, value: BotDifficulty.Normal, key: "normal" },
    { id: "diff_hard", emoji: "😤", style: ButtonStyle.Secondary, value: BotDifficulty.Hard, key: "hard" },
    { id: "diff_impossible", emoji: "💀", style: ButtonStyle.Danger, value: BotDifficulty.Impossible, key: "impossible" },
] as const;

/** Difficulty menu shown when playing against a bot. `interaction` must already be deferred. */
export class MenuSelectDifficulty {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly challenger: User;
    private readonly locale: DifficultyLocale;
    private readonly cooldownKey: string;

    constructor(manager: GameManager, interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], locale: DifficultyLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.challenger = players[0];
        this.locale = locale;
        this.cooldownKey = `${players[0].id}-${players[1].id}-${gameName}`;
    }

    /** Shows the menu and resolves to the challenger's choice with the interaction the game must edit, or `null` on timeout. */
    async ask(): Promise<{ difficulty: BotDifficulty; interaction: RepliableInteraction } | null> {
        const response = await safeFollowUp(this.interaction, {
            components: [this.buildContainer()],
            flags: MessageFlags.IsComponentsV2,
        });
        if (!response) return null;

        this.manager.cooldowns.add(this.cooldownKey, MENU_TIMEOUT);

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: MENU_TIMEOUT,
                filter: b => {
                    if (b.user.id === this.challenger.id) return true;
                    safeNotify(b, {
                        embeds: [{ description: this.locale.notYourChoice, color: Colors.Red }],
                        flags: MessageFlags.Ephemeral,
                    });
                    return false;
                },
            })
            .catch(() => null);

        if (!btn) {
            await safeMessageEdit(response, { components: [this.buildContainer(true, this.locale.expired, this.manager.colors.end)] });
            this.manager.cooldowns.delete(this.cooldownKey);
            return null;
        }

        const found = DIFFICULTY_BUTTONS.find(b => b.id === btn.customId);
        if (!found) return null;

        const updated = await safeUpdate(btn, { components: [this.buildContainer(true, this.locale.starting(this.locale[found.key]))] });
        return { difficulty: found.value, interaction: updated ? btn : this.interaction };
    }

    private buildContainer(disabled = false, status = this.locale.selectPrompt, color: number = this.manager.colors.play): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.locale.title))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    ...DIFFICULTY_BUTTONS.map(b => new ButtonBuilder().setCustomId(b.id).setLabel(this.locale[b.key]).setEmoji(b.emoji).setStyle(b.style).setDisabled(disabled))
                )
            );
    }
}

/** Validates the options shared by every game. Runs before the invite, so a bad value never reaches the players. */
export function gameCheck(options: GameOptionsType) {
    if (options.turnTimeout !== undefined && (options.turnTimeout < 15 || options.turnTimeout > 360)) {
        throw new WynhamGamesError(WynhamErrorCode.InvalidTurnTimeout, { detail: `(received: ${options.turnTimeout})` });
    }
    if ("lifeCount" in options && options.lifeCount !== undefined && !(Number.isInteger(options.lifeCount) && options.lifeCount >= 1 && options.lifeCount <= 9)) {
        throw new WynhamGamesError(WynhamErrorCode.InvalidLifeCount, { detail: `(received: ${options.lifeCount})`, game: GameNameType.Hangman });
    }
}

/** Returns the built-in translations for `locale`, falling back to English (US). */
export function getLang(locale?: Locale): GameLocale {
    return locale && isSupportedLocale(locale) ? locales[locale] : locales[Locale.EnglishUS];
}

export function isSupportedLocale(locale: string): locale is keyof typeof locales {
    return Object.hasOwn(locales, locale);
}

/*
 * Process-wide cooldown store, shared by every `GameManager` instance: a player busy
 * in a game on one manager is seen as playing by all of them. Only the TTL matters.
 */
const cooldowns = new LRUCache<string, true>({ max: 10_000, ttlAutopurge: true });

export class CooldownsManager {
    /** Seconds left on `key`, `0` when it is not set. */
    static see(key: string): number {
        return Math.max(0, Math.ceil(cooldowns.getRemainingTTL(key) / 1000));
    }

    /** Sets `key` unless it is already running. */
    static add(key: string, time: number) {
        if (!cooldowns.has(key)) cooldowns.set(key, true, { ttl: time });
    }

    /** Restarts `key` only if it is still running. */
    static reset(key: string, time: number) {
        if (cooldowns.has(key)) cooldowns.set(key, true, { ttl: time });
    }

    static delete(key: string) {
        cooldowns.delete(key);
    }

    /** Sets `key`, overwriting any running cooldown. */
    static replace(key: string, time: number) {
        cooldowns.set(key, true, { ttl: time });
    }
}
