import type { HangmanOptions, IGame } from "../structures/Types";
import * as varHang from "../Variables";

import {
    ActionRowBuilder,
    ComponentType,
    ContainerBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    StringSelectMenuInteraction,
    MessageFlags,
    Colors,
    RepliableInteraction,
    User,
    InteractionCollector,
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

    private collector: InteractionCollector<any> | null = null;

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
        this.lifeCount = options?.lifeCount ?? 6;
        if (this.lifeCount >= 10)
            throw new Error(`The parameter "lifeCount" must be lower than 10 (received: ${this.lifeCount})`);

        this.title = lang.title ?? "Pendu";
        this.word = varHang.WORDS[Math.floor(Math.random() * varHang.WORDS.length)]!;
    }

    private getStage(): string {
        const startStage = Math.max(0, 9 - this.lifeCount);
        const index = startStage + this.wrongCount;
        return varHang.HANGMAN_STAGES[Math.min(index, 9)]!;
    }

    private async handleSelect(components: StringSelectMenuInteraction): Promise<void> {
        await components.deferUpdate();

        const player = this.players[this.currentPlayer]!;
        if (components.user.id !== player.id) {
            return void components.followUp({
                embeds: [{ description: "> \`❌\` Ce n'est pas ton tour.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        const letter = components.values[0]!.toUpperCase();
        if (this.guessed.has(letter)) {
            await components.followUp({
                embeds: [
                    {
                        description: `> \`❌\` Tu as déjà proposé la lettre **${letter}**.`,
                        color: Colors.Red,
                    },
                ],
                flags: MessageFlags.Ephemeral,
            });
            return;
        }

        this.guessed.add(letter);
        if (!this.word.includes(letter)) this.wrongCount++;

        const wordKnown = this.word.split("").every(l => this.guessed.has(l));
        if (wordKnown) {
            await this.interaction.editReply({
                components: [
                    this.buildContainer(
                        `> \`🎉\` **Bravo ${player.username}** ! Le mot était **${this.word}**.`,
                        this.colors.win,
                        true
                    ),
                ],
            });
            this.cleanup();
            return;
        }

        if (this.wrongCount >= this.lifeCount) {
            await this.interaction.editReply({
                components: [
                    this.buildContainer(`> \`💀\` **Perdu !** Le mot était **${this.word}**.`, this.colors.lose, true),
                ],
            });
            this.cleanup();
            return;
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;

        await this.interaction.editReply({
            components: [this.buildContainer(`Tour de **${next.username}** — Bonne chance !`)],
        });
    }

    private buildContainer(status: string, color?: number, disabled = false): ContainerBuilder {
        const livesLeft = this.lifeCount - this.wrongCount;
        const lives = "❤️".repeat(livesLeft) + "🖤".repeat(this.wrongCount);
        const wordLine = `\`${this.word
            .split("")
            .map(l => (this.guessed.has(l) ? l : "_"))
            .join(" ")}\``;
        const wrong = [...this.guessed].filter(l => !this.word.includes(l));
        const wrongLine = wrong.length
            ? `Lettres incorrectes : **${wrong.join(", ")}**`
            : "*Aucune lettre incorrecte pour l'instant.*";

        const base = new ContainerBuilder()
            .setAccentColor(color ?? this.colors.play)
            .addTextDisplayComponents(text => text.setContent(`## ${this.title}`))
            .addTextDisplayComponents(text => text.setContent(this.getStage()))
            .addTextDisplayComponents(text => text.setContent(`${lives}\n\n${wordLine}`))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(wrongLine))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(status));

        if (!disabled) {
            const menuAM = this.buildLetterMenu("hangman_am", "Lettres A → M", varHang.LETTERS_AM);
            const menuNZ = this.buildLetterMenu("hangman_nz", "Lettres N → Z", varHang.LETTERS_NZ);
            if (menuAM) base.addActionRowComponents(menuAM);
            if (menuNZ) base.addActionRowComponents(menuNZ);
        }

        return base;
    }

    private buildLetterMenu(
        id: string,
        placeholder: string,
        letters: string
    ): ActionRowBuilder<StringSelectMenuBuilder> | null {
        const available = letters.split("").filter(l => !this.guessed.has(l));
        if (available.length === 0) return null;

        const menu = new StringSelectMenuBuilder()
            .setCustomId(id)
            .setPlaceholder(placeholder)
            .addOptions(available.map(l => new StringSelectMenuOptionBuilder().setLabel(l).setValue(l)));

        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    }

    async launch(): Promise<void> {
        const message = await this.interaction.editReply({
            components: [
                this.buildContainer(`Tour de **${this.players[this.currentPlayer]!.username}** — Devinez le mot !`),
            ],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            componentType: ComponentType.StringSelect,
            time: 300_000,
            filter: sel => {
                if (this.players.some(p => p.id === sel.user.id)) return true;
                sel.reply({
                    embeds: [{ description: "> \`❌\` Ce n'est pas ta partie.", color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (sel: StringSelectMenuInteraction) => this.handleSelect(sel));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time") {
                await this.interaction
                    .editReply({
                        components: [
                            this.buildContainer(
                                `> \`⏱️\` Temps écoulé — Le mot était **${this.word}**.`,
                                this.colors.lose,
                                true
                            ),
                        ],
                    })
                    .catch(() => {});
            }
        });
    }

    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
    }
}
