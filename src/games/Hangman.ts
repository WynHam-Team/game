import type { HangmanOptions, IGame } from "../structures/Types";
import * as varHang from "../Variables";

import {
    ActionRowBuilder,
    ComponentType,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    StringSelectMenuInteraction,
    MessageFlags,
    Message,
    Colors,
    RepliableInteraction,
    User,
    ButtonBuilder,
    ButtonStyle,
    ButtonInteraction,
} from "discord.js";

export default class Hangman implements IGame {
    private readonly interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; lose: number };
    private readonly title: string;
    private readonly lifeCount: number;

    private currentPlayer: 0 | 1 = 0;

    private readonly word: string;
    private readonly guessed = new Set<string>();
    private wrongCount = 0;
    private message: Message | null = null;
    private gameOver = false;

    constructor(interaction: RepliableInteraction, options: HangmanOptions) {
        this.interaction = interaction;
        this.players = options.players;
        const lang = options.lang ?? {};
        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            lose: theme.colors?.lose ?? 0x808080,
        };
        this.lifeCount = options.param?.lifeCount ?? 6;
        this.title = lang.title ?? "Pendu";
        this.word =
            varHang.WORDS[Math.floor(Math.random() * varHang.WORDS.length)]!;
    }

    async launch(): Promise<void> {
        const invited = this.players[1]!;

        const inviteMsg = await this.interaction.followUp({
            components: [this.buildContainerPlayer(invited)],
            flags: MessageFlags.IsComponentsV2,
            fetchReply: true,
        });

        const approval = await inviteMsg
            .awaitMessageComponent({
                componentType: ComponentType.Button,
                time: 60_000,
                filter: (btn: ButtonInteraction) => btn.user.id === invited.id,
            })
            .catch(() => null);

        if (!approval || approval.customId === "hang_no") {
            await approval
                ?.update({
                    components: [this.buildContainerDeclined()],
                })
                .catch(() =>
                    inviteMsg.edit({ components: [this.buildContainerDeclined()] }),
                );
            return;
        }

        const { resource: startResource } = await approval.update({
            components: [
                this.buildContainer(
                    `Tour de **${this.players[this.currentPlayer]!.username}** — Devinez le mot !`,
                ),
            ],
            withResponse: true,
        });
        this.message = startResource!.message!;

        const collector = this.message.createMessageComponentCollector({
            componentType: ComponentType.StringSelect,
            time: 300_000,
            filter: (sel) => {
                if (this.players.some((p) => p.id === sel.user.id)) return true;
                sel.followUp({
                    embeds: [
                        { description: "❌ Ce n'est pas ta partie.", color: Colors.Red },
                    ],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        collector.on("collect", (sel: StringSelectMenuInteraction) =>
            this.handleSelect(sel),
        );
        collector.on("end", () => this.handleEnd());
    }

    private async handleSelect(
        interaction: StringSelectMenuInteraction,
    ): Promise<void> {
        if (this.gameOver) return void interaction.deferUpdate();

        const player = this.players[this.currentPlayer]!;
        if (interaction.user.id !== player.id) {
            return void interaction.reply({
                embeds: [
                    { description: "❌ Ce n'est pas ton tour.", color: Colors.Red },
                ],
                flags: MessageFlags.Ephemeral,
            });
        }

        const letter = interaction.values[0]!.toUpperCase();

        if (this.guessed.has(letter)) {
            await interaction.reply({
                embeds: [
                    {
                        description: `❌ Tu as déjà proposé la lettre **${letter}**.`,
                        color: Colors.Red,
                    },
                ],
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        this.guessed.add(letter);

        if (!this.word.includes(letter)) this.wrongCount++;

        const wordKnown = this.word.split("").every((l) => this.guessed.has(l));

        if (wordKnown) {
            this.gameOver = true;
            return void interaction.update({
                components: [
                    this.buildContainer(
                        `🎉 **Bravo ${player.username}** ! Le mot était **${this.word}**.`,
                        this.colors.win,
                        true,
                    ),
                ],
            });
        }

        if (this.wrongCount >= (this.lifeCount ?? 6)) {
            this.gameOver = true;
            return void interaction.update({
                components: [
                    this.buildContainer(
                        `💀 **Perdu !** Le mot était **${this.word}**.`,
                        this.colors.lose,
                        true,
                    ),
                ],
            });
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;

        await interaction.update({
            components: [
                this.buildContainer(`Tour de **${next.username}** — Bonne chance !`),
            ],
        });
    }

    private async handleEnd(): Promise<void> {
        if (!this.message || this.gameOver) return;
        await this.message
            .edit({
                components: [
                    this.buildContainer(
                        `⏱️ Temps écoulé — Le mot était **${this.word}**.`,
                        this.colors.lose,
                        true,
                    ),
                ],
            })
            .catch(() => { });
    }

    private buildContainerDeclined(): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(this.colors.lose)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## ${this.title}`),
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent("❌ L'invitation a été refusée."),
            );
    }

    private buildContainerPlayer(player: User): ContainerBuilder {
        return new ContainerBuilder()
            .setAccentColor(this.colors.play)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## ${this.title}`),
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${player} — Tu as été invité à jouer au **${this.title}** !\nAcceptes-tu la partie ?`,
                ),
            )
            .addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId("hang_yes")
                        .setLabel("✅ Accepter")
                        .setStyle(ButtonStyle.Success),
                    new ButtonBuilder()
                        .setCustomId("hang_no")
                        .setLabel("❌ Refuser")
                        .setStyle(ButtonStyle.Danger),
                ),
            );
    }

    private buildContainer(
        status: string,
        color?: number,
        disabled = false,
    ): ContainerBuilder {
        const livesLeft = this.lifeCount - this.wrongCount;
        const lives = "❤️".repeat(livesLeft) + "🖤".repeat(this.wrongCount);
        const wordLine = `\`${this.word
            .split("")
            .map((l) => (this.guessed.has(l) ? l : "_"))
            .join(" ")}\``;
        const wrong = [...this.guessed].filter((l) => !this.word.includes(l));
        const wrongLine = wrong.length
            ? `Lettres incorrectes : **${wrong.join(", ")}**`
            : "*Aucune lettre incorrecte pour l'instant.*";

        const base = new ContainerBuilder()
            .setAccentColor(color ?? this.colors.play)
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`## ${this.title}`),
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    varHang.HANGMAN_STAGES[this.wrongCount]!,
                ),
            )
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`${lives}\n\n${wordLine}`),
            )
            .addSeparatorComponents(
                new SeparatorBuilder()
                    .setDivider(true)
                    .setSpacing(SeparatorSpacingSize.Small),
            )
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(wrongLine))
            .addSeparatorComponents(
                new SeparatorBuilder()
                    .setDivider(true)
                    .setSpacing(SeparatorSpacingSize.Small),
            )
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status));

        if (!disabled) {
            const menuAM = this.buildLetterMenu(
                "hangman_am",
                "Lettres A → M",
                varHang.LETTERS_AM,
            );
            const menuNZ = this.buildLetterMenu(
                "hangman_nz",
                "Lettres N → Z",
                varHang.LETTERS_NZ,
            );
            if (menuAM) base.addActionRowComponents(menuAM);
            if (menuNZ) base.addActionRowComponents(menuNZ);
        }

        return base;
    }

    private buildLetterMenu(
        id: string,
        placeholder: string,
        letters: string,
    ): ActionRowBuilder<StringSelectMenuBuilder> | null {
        const available = letters.split("").filter((l) => !this.guessed.has(l));
        if (available.length === 0) return null;

        const menu = new StringSelectMenuBuilder()
            .setCustomId(id)
            .setPlaceholder(placeholder)
            .addOptions(
                available.map((l) =>
                    new StringSelectMenuOptionBuilder().setLabel(l).setValue(l),
                ),
            );

        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    }
}
