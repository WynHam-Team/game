import { GameNameType, type HangmanOptions, type IGame, type GameLocale, type HangmanLocale, type GameManagerType } from "@/structures/Types";
import * as varHang from "@/variables";
import {
    ActionRowBuilder,
    ContainerBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    StringSelectMenuInteraction,
    MessageFlags,
    Colors,
    RepliableInteraction,
    User,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    LabelBuilder,
    ButtonBuilder,
    ButtonStyle,
    ButtonInteraction,
    InteractionCollector,
    ModalSubmitInteraction,
} from "discord.js";

export default class Hangman implements IGame {
    public readonly gameName = GameNameType.Hangman;
    private readonly manager: GameManagerType;
    private interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; lose: number };
    private readonly title: string;
    private readonly lifeCount: number;
    private readonly loc: HangmanLocale;
    private currentPlayer: 0 | 1 = 0;
    private readonly word: string;
    private readonly wordLetters: readonly string[];
    // Letters and full words already tried (correct or not).
    private readonly guessed = new Set<string>();
    private wrongCount = 0;
    private isModal: boolean = false;
    private collector: InteractionCollector<any> | null = null;
    private readonly turnTimeout: number;
    private readonly cooldownKey: string;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: HangmanOptions, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;
        this.cooldownKey = `${this.players[0].id}-${this.players[1].id}-${this.gameName}`;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;

        this.loc = gameLocale.hangman;

        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            lose: theme.colors?.lose ?? 0x808080,
        };

        this.lifeCount = options?.lifeCount ?? 6;
        if (this.lifeCount >= 10) throw new Error(`The parameter "lifeCount" must be lower than 10 (received: ${this.lifeCount})`);

        this.title = options.lang?.title ?? this.loc.title;
        this.word = this.loc.words[Math.floor(Math.random() * this.loc.words.length)]!;
        this.wordLetters = this.word.split("");
    }

    // Stage offset by lifeCount so shorter games start closer to the end of the art.
    private getStage(): string {
        const startStage = Math.max(0, 9 - this.lifeCount);
        const index = startStage + this.wrongCount;
        return varHang.HANGMAN_STAGES[Math.min(index, 9)]!;
    }

    private async handleComponents(components: StringSelectMenuInteraction | ButtonInteraction | ModalSubmitInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;

        if (components.user.id !== player.id) {
            return void (await components.reply({
                embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        if (components.isStringSelectMenu()) {
            await components.deferUpdate();
            this.interaction = components;

            const letter = components.values[0]!.toUpperCase();
            if (this.guessed.has(letter)) {
                return void (await components.followUp({
                    embeds: [{ description: this.loc.alreadyGuessed(letter), color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                }));
            }

            this.guessed.add(letter);
            if (!this.word.includes(letter)) this.wrongCount++;

            const wordKnown = this.wordLetters.every(l => this.guessed.has(l));
            if (wordKnown) {
                this.cleanup();
                return void (await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)],
                    flags: MessageFlags.IsComponentsV2,
                }));
            }

            if (this.wrongCount >= this.lifeCount) {
                this.cleanup();
                return void (await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.lose(this.word), this.colors.lose, true)],
                    flags: MessageFlags.IsComponentsV2,
                }));
            }

            this.manager.cooldowns.reset(this.cooldownKey, 300_000);
            this.collector?.resetTimer();

            this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
            const next = this.players[this.currentPlayer]!;

            await this.interaction.editReply({
                components: [this.buildContainer(this.loc.turn(next.username))],
                flags: MessageFlags.IsComponentsV2,
            });
        } else if (components.isButton()) {
            await components.showModal(this.buildModalWord());

            if (this.isModal) return;
            this.isModal = true;

            const modalSubmit = await components.awaitModalSubmit({ time: 60_000 }).catch(() => null);

            if (!modalSubmit) return;
            this.isModal = false;

            await modalSubmit.deferUpdate();

            const guess = modalSubmit.fields.getTextInputValue("value").toUpperCase().trim();
            if (guess === this.word) {
                this.cleanup();
                return void (await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)],
                    flags: MessageFlags.IsComponentsV2,
                }));
            } else {
                if (this.guessed.has(guess)) {
                    return void (await modalSubmit.followUp({
                        embeds: [{ description: this.loc.alreadyGuessedWord(guess), color: Colors.Red }],
                        flags: MessageFlags.Ephemeral,
                    }));
                }

                // A wrong full-word guess costs two lives.
                this.wrongCount += 2;
                this.wrongCount = Math.min(this.wrongCount, this.lifeCount);
                this.guessed.add(guess);

                if (this.wrongCount >= this.lifeCount) {
                    this.cleanup();
                    return void (await this.interaction.editReply({
                        components: [this.buildContainer(this.loc.lose(this.word), this.colors.lose, true)],
                        flags: MessageFlags.IsComponentsV2,
                    }));
                }

                this.manager.cooldowns.reset(this.cooldownKey, 300_000);
                this.collector?.resetTimer();

                this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
                const next = this.players[this.currentPlayer]!;

                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.turn(next.username))],
                    flags: MessageFlags.IsComponentsV2,
                });
            }
        }
    }

    private buildContainer(status: string, color?: number, disabled = false): ContainerBuilder {
        const livesLeft = this.lifeCount - this.wrongCount;
        const lives = "❤️".repeat(livesLeft) + "🖤".repeat(this.wrongCount);
        const wordLine = `\`${this.wordLetters.map(l => (this.guessed.has(l) ? l : "_")).join(" ")}\``;
        const wrong = [...this.guessed].filter(l => !this.word.includes(l));
        const wrongLine = wrong.length ? this.loc.wrongLetters(wrong.join(", ")) : this.loc.noWrongLetters;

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
            const menuAM = this.buildLetterMenu("hangman_am", this.loc.menuLettersAM, varHang.LETTERS_AM);
            const menuNZ = this.buildLetterMenu("hangman_nz", this.loc.menuLettersNZ, varHang.LETTERS_NZ);
            if (menuAM) base.addActionRowComponents(menuAM);
            if (menuNZ) base.addActionRowComponents(menuNZ);
            base.addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId("hangman_guess").setLabel(this.loc.guessButton).setStyle(ButtonStyle.Primary))
            );
        }
        return base;
    }

    // Returns null when every letter in the subset has already been guessed (empty menu).
    private buildLetterMenu(id: string, placeholder: string, letters: string): ActionRowBuilder<StringSelectMenuBuilder> | null {
        const available = letters.split("").filter(l => !this.guessed.has(l));
        if (available.length === 0) return null;

        const menu = new StringSelectMenuBuilder()
            .setCustomId(id)
            .setPlaceholder(placeholder)
            .addOptions(available.map(l => new StringSelectMenuOptionBuilder().setLabel(l).setValue(l)));

        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    }

    private buildModalWord() {
        const textInputWord = new TextInputBuilder().setCustomId("value").setStyle(TextInputStyle.Paragraph).setMaxLength(50).setMinLength(1);
        const labelWord = new LabelBuilder().setLabel(this.loc.modalLabel).setTextInputComponent(textInputWord);
        const modal = new ModalBuilder().setTitle(this.loc.modalTitle).setCustomId("hangman_mdl").setLabelComponents(labelWord);
        return modal;
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 300_000);

        const message = await this.interaction.editReply({
            components: [this.buildContainer(this.loc.firstTurn(this.players[this.currentPlayer]!.username))],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            time: 300_000,
            idle: this.turnTimeout,
            filter: i => {
                if (this.players.some(p => p.id === i.user.id)) return true;
                i.reply({
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (i: StringSelectMenuInteraction | ModalSubmitInteraction | ButtonInteraction) => this.handleComponents(i));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time" || reason === "idle") {
                await this.interaction
                    .editReply({
                        components: [this.buildContainer(this.loc.timeout(this.word), this.colors.lose, true)],
                        flags: MessageFlags.IsComponentsV2,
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

        this.manager.cooldowns.delete(this.cooldownKey);
    }
}
