import { BotDifficulty, GameNameType, GameOptionsType, InviteResult } from "./Types";
import type { InviteLocale, DifficultyLocale, GameLocale } from "@/locales/types";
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
import { LRUCache } from "lru-cache/raw";
import { GameManager } from "./GameManager";

/** Invite menu that waits for the challenged player's answer before starting the game. */
export class MenuWaitPlayer {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly gameName: GameNameType;
    private readonly players: [User, User];
    private readonly data: { title: string };
    private readonly locale: InviteLocale;

    /**
     * @param interaction An already-deferred interaction (deferReply already called).
     * @param players Tuple of [challenger, challenged].
     * @param data Display data for the menu.
     * @param locale Invite locale strings. Default: `enUS.invite`.
     */
    constructor(
        manager: GameManager,
        interaction: RepliableInteraction,
        gameName: GameNameType,
        players: [User, User],
        data: { title: string },
        locale?: Locale
    ) {
        this.manager = manager;
        this.interaction = interaction;
        this.gameName = gameName;
        this.players = players;
        this.data = data;
        this.locale = getLang(locale).invite;
    }

    /**
     * Sends the invite, waits for a response and automatically launches the game if accepted.
     */
    async verify(): Promise<boolean> {
        const { result, interaction } = await this.waitForAnswer();
        if (result !== "accepted" || !interaction) return false;
        return true;
    }

    /**
     * Sends only the invite message and returns the result without launching the game.
     * Prefer `start()` for standard use.
     */
    async waitForAnswer(): Promise<{ result: InviteResult; interaction: RepliableInteraction }> {
        const [challenger, challenged] = this.players;

        const response = await this.interaction.followUp({
            components: [
                this.buildInviteContainer(
                    challenger,
                    challenged,
                    this.locale.question(`<@${challenged.id}>`),
                    Colors.Green
                ),
            ],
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
                            content: this.locale.notYourChallenge,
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
                    components: [
                        this.buildInviteContainer(
                            challenger,
                            challenged,
                            `⏱️ ${this.locale.timeout(challenged.username)}`,
                            Colors.Red,
                            true
                        ),
                    ],
                })
                .catch(() => {});

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return { result: InviteResult.Timeout, interaction: this.interaction };
        }

        if (btn.customId === "c4_decline") {
            await btn.update({
                components: [
                    this.buildInviteContainer(
                        challenger,
                        challenged,
                        this.locale.declined(challenged.username),
                        Colors.Red,
                        true
                    ),
                ],
            });

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return { result: InviteResult.Declined, interaction: this.interaction };
        }

        this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
        return { result: InviteResult.Accepted, interaction: this.interaction };
    }

    private buildInviteContainer(
        challenger: User,
        challenged: User,
        status: string,
        color: number,
        disabled = false
    ): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ⚔️ ${this.data.title}`))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `🔴 **${challenger.username}** challenges 🟡 **${challenged.username}**!\n\n${status}`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId("c4_accept")
                        .setLabel(this.locale.accept)
                        .setEmoji("✅")
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(disabled),
                    new ButtonBuilder()
                        .setCustomId("c4_decline")
                        .setLabel(this.locale.decline)
                        .setEmoji("❌")
                        .setStyle(ButtonStyle.Danger)
                        .setDisabled(disabled)
                )
            );
    }
}

const COLOR_DEFAULT = 0x5865f2;
const COLOR_TIMEOUT = 0x808080;

const BUTTONS = [
    { id: "diff_easy", emoji: "😴", style: ButtonStyle.Success, value: BotDifficulty.Easy, key: "easy" as const },
    { id: "diff_normal", emoji: "😐", style: ButtonStyle.Primary, value: BotDifficulty.Normal, key: "normal" as const },
    { id: "diff_hard", emoji: "😤", style: ButtonStyle.Secondary, value: BotDifficulty.Hard, key: "hard" as const },
    {
        id: "diff_impossible",
        emoji: "💀",
        style: ButtonStyle.Danger,
        value: BotDifficulty.Impossible,
        key: "impossible" as const,
    },
] as const;

/** Difficulty selection menu, shown only when playing against a bot. */
export class MenuSelectDifficulty {
    private readonly manager: GameManager;
    private readonly interaction: RepliableInteraction;
    private readonly gameName: GameNameType;
    private readonly players: [User, User];
    private readonly locale: DifficultyLocale;

    /**
     * @param interaction An already-deferred interaction (deferReply already called).
     * @param locale Difficulty locale strings. Default: `enUS.difficulty`.
     */
    constructor(
        manager: GameManager,
        interaction: RepliableInteraction,
        gameName: GameNameType,
        players: [User, User],
        locale?: Locale
    ) {
        this.manager = manager;
        this.interaction = interaction;
        this.gameName = gameName;
        this.players = players;
        this.locale = getLang(locale).difficulty;
    }

    /**
     * Displays the selection menu and waits for the challenger's choice.
     * @returns The chosen difficulty with the message to pass to `launch()`, or `null` on timeout.
     */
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
                            content: this.locale.notYourChoice,
                            flags: MessageFlags.Ephemeral,
                        });
                        return false;
                    }
                    return true;
                },
            })
            .catch(() => null);

        if (!btn) {
            await response
                .edit({ components: [this.buildContainer(true, this.locale.expired, COLOR_TIMEOUT)] })
                .catch(() => {});

            this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
            return null;
        }

        const found = BUTTONS.find(b => b.id === btn.customId);
        if (!found) return null;

        const label = this.locale[found.key];
        await btn.update({
            components: [this.buildContainer(true, this.locale.starting(label))],
        });

        this.manager.cooldowns.delete(`${challenger.id}-${challenged.id}-${this.gameName}`);
        return { difficulty: found.value, message: response };
    }

    private buildContainer(
        disabled = false,
        status = this.locale.selectPrompt,
        color = COLOR_DEFAULT
    ): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.locale.title))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    ...BUTTONS.map(b =>
                        new ButtonBuilder()
                            .setCustomId(b.id)
                            .setLabel(this.locale[b.key])
                            .setEmoji(b.emoji)
                            .setStyle(b.style)
                            .setDisabled(disabled)
                    )
                )
            );
    }
}

export function gameCheck(options: GameOptionsType) {
    if (options.players[0].id === options.players[1].id) {
        throw new Error("The two players must be different.");
    }

    if (options.turnTimeout) {
        if (options.turnTimeout < 15)
            throw new Error(
                `The "turnTimeout" parameter must be greater than or equal to 15 (received: ${options.turnTimeout})`
            );
        if (options.turnTimeout > 360)
            throw new Error(
                `The "turnTimeout" parameter must be less than or equal to 360 (received: ${options.turnTimeout})`
            );
    }
}

/**
 * Get the locale for the game.
 * If no locale is provided in the options, return the default locale.
 */
export function getLang(locale?: Locale): GameLocale {
    if (!locale) return locales[Locale.EnglishUS];
    return locales[locale as keyof typeof locales] ?? locales[Locale.EnglishUS];
}

const cooldowns = new LRUCache<string, number>({ max: 10_000, ttlAutopurge: true });
export class CooldownsManager {
    static seeAdd(key: string, time: number): number {
        const now = Date.now();
        const last = cooldowns.get(key);

        if (last) return secsLeft(last, time, now);

        cooldowns.set(key, now, { ttl: time });
        return 0;
    }

    static see(key: string, time: number) {
        const last = cooldowns.get(key);
        if (last) return secsLeft(last, time, Date.now());
        return 0;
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

const secsLeft = (last: number, time: number, now: number) => Math.max(0, Math.ceil((last + time - now) / 1000));
