import { BotDifficulty, type IGame, type InviteResult } from "./Types";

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

/** Résultat d'une invitation envoyée par `MenuWaitPlayer`. */

/** Menu d'invitation qui attend la réponse du joueur challengé avant de lancer la partie. */
export class MenuWaitPlayer {
    private readonly client: Client;
    private readonly interaction: RepliableInteraction;
    private readonly data: { title: string };

    /**
     * @param client Le client Discord.js.
     * @param interaction L'interaction déjà différée (deferReply effectué).
     * @param data Données d'affichage du menu.
     */
    constructor(client: Client, interaction: RepliableInteraction, data: { title: string }) {
        this.client = client;
        this.interaction = interaction;
        this.data = data;
    }

    /**
     * Envoie l'invitation, attend la réponse et lance automatiquement le jeu si acceptée.
     * @param game Instance du jeu à lancer (doit implémenter `IGame`).
     * @param challenger Joueur qui envoie le défi.
     * @param challenged Joueur qui reçoit le défi.
     */
    async start(game: IGame, challenger: User, challenged: User): Promise<void> {
        const { result, message } = await this.waitForAnswer(challenger, challenged);
        if (result !== "accepted" || !message) return;
        await game.launch(message);
    }

    /**
     * Envoie uniquement le message d'invitation et retourne le résultat sans lancer le jeu.
     * Préférer `start()` pour un usage standard.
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
                    `<@${challenged.id}>, acceptes-tu le défi ?`,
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
                            content: "❌ Ce défi ne te concerne pas.",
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
                            `⏱️ **${challenged.username}** n'a pas répondu au défi.`,
                            Colors.Red,
                            true
                        ),
                    ],
                })
                .catch(() => {});
            return { result: "timeout", message: response };
        }

        if (btn.customId === "c4_decline") {
            await btn.update({
                components: [
                    this.buildInviteContainer(
                        challenger,
                        challenged,
                        `**${challenged.username}** a refusé le défi.`,
                        Colors.Red,
                        true
                    ),
                ],
            });
            return { result: "declined", message: response };
        }

        await btn.update({
            components: [
                this.buildInviteContainer(challenger, challenged, "⏳ Lancement de la partie...", Colors.Blue, true),
            ],
        });
        return { result: "accepted", message: response };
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
            .addTextDisplayComponents(text => text.setContent(`## ⚔️ ${this.data.title}`))
            .addTextDisplayComponents(text =>
                text.setContent(`🔴 **${challenger.username}** défie 🟡 **${challenged.username}** !\n\n${status}`)
            )
            .addSeparatorComponents(separator => separator.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addActionRowComponents(actionRow =>
                actionRow.addComponents(
                    new ButtonBuilder()
                        .setCustomId("c4_accept")
                        .setLabel("Accepter")
                        .setEmoji("✅")
                        .setStyle(ButtonStyle.Success)
                        .setDisabled(disabled),
                    new ButtonBuilder()
                        .setCustomId("c4_decline")
                        .setLabel("Refuser")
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
    {
        id: "diff_easy",
        label: "Facile",
        emoji: "😴",
        style: ButtonStyle.Success,
        value: BotDifficulty.Easy,
    },
    {
        id: "diff_normal",
        label: "Normal",
        emoji: "😐",
        style: ButtonStyle.Primary,
        value: BotDifficulty.Normal,
    },
    {
        id: "diff_hard",
        label: "Difficile",
        emoji: "😤",
        style: ButtonStyle.Secondary,
        value: BotDifficulty.Hard,
    },
    {
        id: "diff_impossible",
        label: "Impossible",
        emoji: "💀",
        style: ButtonStyle.Danger,
        value: BotDifficulty.Impossible,
    },
] as const;

/** Menu de sélection de la difficulté du bot, affiché uniquement lors d'une partie contre un bot. */
export class MenuSelectDifficulty {
    /**
     * @param interaction L'interaction déjà différée (deferReply effectué).
     */
    constructor(private readonly interaction: RepliableInteraction) {}

    /**
     * Affiche le menu de sélection et attend le choix du challenger.
     * @param challenger Le joueur qui doit choisir la difficulté.
     * @returns La difficulté choisie avec le message à passer à `launch()`, ou `null` si timeout.
     */
    async waitForAnswer(challenger: User): Promise<{ difficulty: BotDifficulty; message: Message } | null> {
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
                    if (b.user.id !== challenger.id) {
                        b.reply({
                            content: "❌ Ce choix ne te concerne pas.",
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
                    components: [this.buildContainer(true, "⏱️ Sélection expirée.", COLOR_TIMEOUT)],
                })
                .catch(() => {});
            return null;
        }

        const found = BUTTONS.find(b => b.id === btn.customId);
        if (!found) return null;

        await btn.update({
            components: [this.buildContainer(true, `⏳ Lancement en mode **${found.label}**...`)],
        });

        return { difficulty: found.value, message: response };
    }

    private buildContainer(
        disabled = false,
        status = "Sélectionnez le niveau de l'adversaire IA.",
        color = COLOR_DEFAULT
    ): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent("## 🤖 Choisissez la difficulté"))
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
