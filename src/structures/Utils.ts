import { InviteResult, type InviteLocale, type DifficultyLocale, type GameLocale, BotDifficulty, GameNameType, type GameOptionsType } from "./Types";
import { locales } from "@/locales";

import {
    User,
    Message,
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
import { GameManager } from "./GameManager";

/** Invite menu that waits for the challenged player's answer before starting the game. */
export class MenuWaitPlayer {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly gameName: GameNameType;
    private readonly players: [User, User];
    private readonly data: { title: string };
    private readonly locale: InviteLocale;

    // `interaction` must already be deferred. `players` is [challenger, challenged].
    constructor(manager: GameManager, interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], data: { title: string }, locale?: Locale) {
        this.manager = manager;
        this.interaction = interaction;
        this.gameName = gameName;
        this.players = players;
        this.data = data;
        this.locale = getLang(locale).invite;
    }

    /** Sends the invite, waits for a response and resolves to whether it was accepted. */
    async verify(): Promise<boolean> {
        const { result, interaction } = await this.waitForAnswer();
        return result === InviteResult.Accepted && !!interaction;
    }

    /** Sends the invite and returns the result without launching the game. Prefer `verify()`. */
    async waitForAnswer(): Promise<{ result: InviteResult; interaction: RepliableInteraction }> {
        const [challenger, challenged] = this.players;

        const response = await this.interaction.followUp({
            components: [this.buildInviteContainer(challenger, challenged, this.locale.question(`<@${challenged.id}>`), Colors.Green)],
            flags: MessageFlags.IsComponentsV2,
            fetchReply: true,
        });

        this.manager.cooldowns.add(`${challenger.id}-${challenged.id}-${this.gameName}`, 45_000);

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: 45_000,
                filter: b => {
                    if (b.user.id !== this.players[1].id) {
                        b.reply({
                            embeds: [{ description: this.locale.notYourChallenge, color: Colors.Red }],
                            flags: MessageFlags.Ephemeral,
                        });
                        return false;
                    }
                    return true;
                },
            })
            .catch(() => null);

        if (!btn) {
            await this.interaction
                .editReply({
                    components: [this.buildInviteContainer(challenger, challenged, `⏱️ ${this.locale.timeout(challenged.username)}`, Colors.Red, true)],
                })
                .catch(() => {});

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return { result: InviteResult.Timeout, interaction: this.interaction };
        }

        if (btn.customId === "invite_decline") {
            await btn.update({
                components: [this.buildInviteContainer(challenger, challenged, this.locale.declined(challenged.username), Colors.Red, true)],
            });

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return { result: InviteResult.Declined, interaction: this.interaction };
        }

        return { result: InviteResult.Accepted, interaction: this.interaction };
    }

    private buildInviteContainer(challenger: User, challenged: User, status: string, color: number, disabled = false): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ⚔️ ${this.data.title}`))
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

const COLOR_DEFAULT = 0x5865f2;
const COLOR_TIMEOUT = 0x808080;

const BUTTONS = [
    { id: "diff_easy", emoji: "😴", style: ButtonStyle.Success, value: BotDifficulty.Easy, key: "easy" },
    { id: "diff_normal", emoji: "😐", style: ButtonStyle.Primary, value: BotDifficulty.Normal, key: "normal" },
    { id: "diff_hard", emoji: "😤", style: ButtonStyle.Secondary, value: BotDifficulty.Hard, key: "hard" },
    {
        id: "diff_impossible",
        emoji: "💀",
        style: ButtonStyle.Danger,
        value: BotDifficulty.Impossible,
        key: "impossible",
    },
] as const;

/** Difficulty selection menu, shown only when playing against a bot. */
export class MenuSelectDifficulty {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly gameName: GameNameType;
    private readonly players: [User, User];
    private readonly locale: DifficultyLocale;

    // `interaction` must already be deferred.
    constructor(manager: GameManager, interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], locale?: Locale) {
        this.manager = manager;
        this.interaction = interaction;
        this.gameName = gameName;
        this.players = players;
        this.locale = getLang(locale).difficulty;
    }

    /** Shows the menu and waits for the challenger's choice. Returns null on timeout. */
    async waitForAnswer(): Promise<{ difficulty: BotDifficulty; message: Message } | null> {
        const [challenger, challenged] = this.players;

        const response = await this.interaction.followUp({
            components: [this.buildContainer()],
            flags: MessageFlags.IsComponentsV2,
            fetchReply: true,
        });

        this.manager.cooldowns.add(`${challenger.id}-${challenged.id}-${this.gameName}`, 45_000);

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: 45_000,
                filter: b => {
                    if (b.user.id !== challenger.id) {
                        b.reply({
                            embeds: [{ description: this.locale.notYourChoice, color: Colors.Red }],
                            flags: MessageFlags.Ephemeral,
                        });
                        return false;
                    }
                    return true;
                },
            })
            .catch(() => null);

        if (!btn) {
            await response.edit({ components: [this.buildContainer(true, this.locale.expired, COLOR_TIMEOUT)] }).catch(() => {});

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return null;
        }

        const found = BUTTONS.find(b => b.id === btn.customId);
        if (!found) return null;

        const label = this.locale[found.key];
        await btn.update({
            components: [this.buildContainer(true, this.locale.starting(label))],
        });

        return { difficulty: found.value, message: response };
    }

    private buildContainer(disabled = false, status = this.locale.selectPrompt, color = COLOR_DEFAULT): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.locale.title))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    ...BUTTONS.map(b => new ButtonBuilder().setCustomId(b.id).setLabel(this.locale[b.key]).setEmoji(b.emoji).setStyle(b.style).setDisabled(disabled))
                )
            );
    }
}

export function gameCheck(options: GameOptionsType) {
    if (options.players[0].id === options.players[1].id) {
        throw new Error("The two players must be different.");
    }

    if (options.turnTimeout) {
        if (options.turnTimeout < 15) throw new Error(`The "turnTimeout" parameter must be greater than or equal to 15 (received: ${options.turnTimeout})`);
        if (options.turnTimeout > 360) throw new Error(`The "turnTimeout" parameter must be less than or equal to 360 (received: ${options.turnTimeout})`);
    }
}

/** Returns the locale for the game, falling back to English (US) when missing or unknown. */
export function getLang(locale?: Locale): GameLocale {
    if (!locale) return locales[Locale.EnglishUS];
    return locales[locale as keyof typeof locales] ?? locales[Locale.EnglishUS];
}

const cooldowns = new LRUCache<string, number>({ max: 10_000, ttlAutopurge: true });
export class CooldownsManager {
    static see(key: string): number {
        return Math.ceil(cooldowns.getRemainingTTL(key) / 1000);
    }

    static add(key: string, time: number) {
        if (!cooldowns.has(key)) cooldowns.set(key, Date.now(), { ttl: time });
    }

    static reset(key: string, time: number) {
        if (cooldowns.has(key)) cooldowns.set(key, Date.now(), { ttl: time });
    }

    static delete(key: string) {
        cooldowns.delete(key);
    }

    static replace(key: string, time: number) {
        cooldowns.set(key, Date.now(), { ttl: time });
    }
}
