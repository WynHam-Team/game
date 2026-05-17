import { BotDifficulty, GameOptionsType, InviteResult, type IGame } from "./Types";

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
    private readonly client: Client;
    private readonly interaction: RepliableInteraction;
    private readonly data: { title: string };

    /**
     * @param client The Discord.js client.
     * @param interaction An already-deferred interaction (deferReply already called).
     * @param data Display data for the menu.
     */
    constructor(client: Client, interaction: RepliableInteraction, data: { title: string }) {
        this.client = client;
        this.interaction = interaction;
        this.data = data;
    }

    /**
     * Sends the invite, waits for a response and automatically launches the game if accepted.
     * @param game Game instance to launch (must implement `IGame`).
     * @param players Tuple of [challenger, challenged].
     */
    async start(game: IGame, players: [User, User]): Promise<void> {
        const { result, message } = await this.waitForAnswer(players[0], players[1]);
        if (result !== "accepted" || !message) return;
        await game.launch(message);
    }

    /**
     * Sends only the invite message and returns the result without launching the game.
     * Prefer `start()` for standard use.
     */
    async waitForAnswer(
        challenger: User,
        challenged: User
    ): Promise<{ result: InviteResult; message: Message | null }> {
        const response = await this.interaction.followUp({
            components: [
                this.buildInviteContainer(
                    challenger,
                    challenged,
                    `<@${challenged.id}>, do you accept the challenge ?`,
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
                            content: "❌ This challenge is not for you.",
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
                .edit({
                    components: [
                        this.buildInviteContainer(
                            challenger,
                            challenged,
                            `⏱️ **${challenged.username}** did not respond to the challenge.`,
                            Colors.Red,
                            true
                        ),
                    ],
                })
                .catch(() => {});
            return { result: InviteResult.Timeout, message: response };
        }

        if (btn.customId === "c4_decline") {
            await btn.update({
                components: [
                    this.buildInviteContainer(
                        challenger,
                        challenged,
                        `**${challenged.username}** declined the challenge.`,
                        Colors.Red,
                        true
                    ),
                ],
            });
            return { result: InviteResult.Declined, message: response };
        }

        await btn.update({
            components: [
                this.buildInviteContainer(challenger, challenged, "⏳ Starting the game...", Colors.Blue, true),
            ],
        });
        return { result: InviteResult.Accepted, message: response };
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
                        .setLabel("Accept")
                        .setEmoji("✅")
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(disabled),
                    new ButtonBuilder()
                        .setCustomId("c4_decline")
                        .setLabel("Decline")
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
    { id: "diff_easy", label: "Easy", emoji: "😴", style: ButtonStyle.Success, value: BotDifficulty.Easy },
    { id: "diff_normal", label: "Normal", emoji: "😐", style: ButtonStyle.Primary, value: BotDifficulty.Normal },
    { id: "diff_hard", label: "Hard", emoji: "😤", style: ButtonStyle.Secondary, value: BotDifficulty.Hard },
    {
        id: "diff_impossible",
        label: "Impossible",
        emoji: "💀",
        style: ButtonStyle.Danger,
        value: BotDifficulty.Impossible,
    },
] as const;

/** Difficulty selection menu, shown only when playing against a bot. */
export class MenuSelectDifficulty {
    /**
     * @param interaction An already-deferred interaction (deferReply already called).
     */
    constructor(private readonly interaction: RepliableInteraction) {}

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
                            content: "❌ This choice is not for you.",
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
                .edit({ components: [this.buildContainer(true, "⏱️ Selection expired.", COLOR_TIMEOUT)] })
                .catch(() => {});
            return null;
        }

        const found = BUTTONS.find(b => b.id === btn.customId);
        if (!found) return null;

        await btn.update({
            components: [this.buildContainer(true, `⏳ Starting in **${found.label}** mode...`)],
        });

        return { difficulty: found.value, message: response };
    }

    private buildContainer(
        disabled = false,
        status = "Select the opponent difficulty.",
        color = COLOR_DEFAULT
    ): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent("## 🤖 Choose difficulty"))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    ...BUTTONS.map(b =>
                        new ButtonBuilder()
                            .setCustomId(b.id)
                            .setLabel(b.label)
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
        if (options.turnTimeout < 15) throw new Error(`The "turnTimeout" parameter must be greater than or equal to 15 (received: ${options.turnTimeout})`);
        if (options.turnTimeout > 360) throw new Error(`The "turnTimeout" parameter must be less than or equal to 360 (received: ${options.turnTimeout})`);
    }
}