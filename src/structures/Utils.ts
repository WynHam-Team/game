import { BotDifficulty, GameOptionsType, InviteResult, type IGame } from "./Types";
import type { InviteLocale, DifficultyLocale } from "../locales/types";
import { enUS } from "../locales";

import {
    Client,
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
} from "discord.js";

/** Invite menu that waits for the challenged player's answer before starting the game. */
export class MenuWaitPlayer {
    private readonly interaction: RepliableInteraction;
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
        interaction: RepliableInteraction,
        players: [User, User],
        data: { title: string },
        locale: InviteLocale = enUS.invite
    ) {
        this.interaction = interaction;
        this.players = players;
        this.data = data;
        this.locale = locale;
    }

    /**
     * Sends the invite, waits for a response and automatically launches the game if accepted.
     */
    async verify(): Promise<boolean> {
        const { result, interaction } = await this.waitForAnswer(this.players[0], this.players[1]);
        if (result !== "accepted" || !interaction) return false;
        return true;
    }

    /**
     * Sends only the invite message and returns the result without launching the game.
     * Prefer `start()` for standard use.
     */
    async waitForAnswer(
        challenger: User,
        challenged: User
    ): Promise<{ result: InviteResult; interaction: RepliableInteraction }> {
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

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: 30_000,
                filter: b => {
                    if (b.user.id !== challenged.id) {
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
            return { result: InviteResult.Declined, interaction: this.interaction };
        }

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
    private readonly locale: DifficultyLocale;

    /**
     * @param interaction An already-deferred interaction (deferReply already called).
     * @param locale Difficulty locale strings. Default: `enUS.difficulty`.
     */
    constructor(
        private readonly interaction: RepliableInteraction,
        locale: DifficultyLocale = enUS.difficulty
    ) {
        this.locale = locale;
    }

    /**
     * Displays the selection menu and waits for the challenger's choice.
     * @param players Tuple of [challenger, opponent].
     * @returns The chosen difficulty with the message to pass to `launch()`, or `null` on timeout.
     */
    async waitForAnswer(players: [User, User]): Promise<{ difficulty: BotDifficulty; message: Message } | null> {
        const response = await this.interaction.followUp({
            components: [this.buildContainer()],
            flags: MessageFlags.IsComponentsV2,
            fetchReply: true,
        });

        const btn = await response
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: 30_000,
                filter: b => {
                    if (b.user.id !== players[0].id) {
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
