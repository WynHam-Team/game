import { GameNameType, type HangmanOptions, type IGame } from "@/structures/Types";
import type { GameLocale, HangmanLocale } from "@/locales/types";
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
import { GameManager } from "@/structures/GameManager";

/**
 * Hangman game implementation for Discord using Components V2.
 *
 * Supports two players taking turns guessing letters via select menus,
 * or guessing the full word at once via a modal triggered by a button.
 *
 * @implements {IGame}
 *
 * @example
 * ```ts
 * const game = new Hangman(interaction, {
 *   players: [userA, userB],
 *   lifeCount: 6,
 *   locale: fr,
 *   theme: { colors: { play: 0x5865f2, win: 0xffd700, lose: 0x808080 } },
 * });
 * await game.launch();
 * ```
 */
export default class Hangman implements IGame {
    public readonly gameName = GameNameType.Hangman;

    private readonly manager: GameManager;
    /** The original slash command / component interaction used to edit the reply. */
    private readonly interaction: RepliableInteraction;

    /** The two players participating in the game, as a fixed-size tuple. */
    private readonly players: [User, User];

    /** Accent colors for each game state (playing / win / lose). */
    private readonly colors: { play: number; win: number; lose: number };

    /** Title displayed at the top of the game container. */
    private readonly title: string;

    /** Maximum number of wrong guesses allowed before the game is lost. Must be < 10. */
    private readonly lifeCount: number;

    /** Active locale strings for this game instance. */
    private readonly loc: HangmanLocale;

    /** Index of the player whose turn it currently is (0 or 1). */
    private currentPlayer: 0 | 1 = 0;

    /** The secret word to guess, randomly selected from the locale word list. */
    private readonly word: string;

    /** Set of letters already guessed (correct or not). */
    private readonly guessed = new Set<string>();

    /** Current number of wrong letter guesses. */
    private wrongCount = 0;

    private isModal: boolean = false;

    /**
     * The active component collector. Stored so it can be stopped early
     * (e.g. on win, loss, or cleanup).
     */
    private collector: InteractionCollector<any> | null = null;

    /**
     * Creates a new Hangman game instance.
     *
     * @param interaction - The repliable interaction that initiated the game.
     * @param options - Configuration options (players, lifeCount, locale, theme).
     * @throws {Error} If `lifeCount` is >= 10.
     */
    constructor(
        manager: GameManager,
        interaction: RepliableInteraction,
        options: HangmanOptions,
        gameLocale: GameLocale
    ) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;

        this.loc = gameLocale.hangman;

        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            lose: theme.colors?.lose ?? 0x808080,
        };
        this.lifeCount = options?.lifeCount ?? 6;
        if (this.lifeCount >= 10)
            throw new Error(`The parameter "lifeCount" must be lower than 10 (received: ${this.lifeCount})`);

        this.title = options.lang?.title ?? this.loc.title;
        this.word = this.loc.words[Math.floor(Math.random() * this.loc.words.length)]!;
    }

    /**
     * Returns the current hangman ASCII art stage based on the number of wrong guesses.
     *
     * The starting stage is offset by `lifeCount` so that shorter games
     * begin closer to the end of the stage array.
     *
     * @returns The ASCII art string for the current stage.
     */
    private getStage(): string {
        const startStage = Math.max(0, 9 - this.lifeCount);
        const index = startStage + this.wrongCount;
        return varHang.HANGMAN_STAGES[Math.min(index, 9)]!;
    }

    /**
     * Central handler dispatched by the collector for all incoming interactions.
     *
     * Delegates to the appropriate logic based on the interaction type:
     * - `StringSelectMenu` → letter guess
     * - `Button` → full-word guess via modal
     *
     * Also resets the collector timer on every valid interaction.
     *
     * @param components - The incoming interaction (select menu, button, or modal submit).
     */
    private async handleComponents(
        components: StringSelectMenuInteraction | ButtonInteraction | ModalSubmitInteraction
    ): Promise<void> {
        const player = this.players[this.currentPlayer]!;

        if (components.isStringSelectMenu()) {
            await components.deferUpdate();

            if (components.user.id !== player.id) {
                return void components.followUp({
                    embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
            }

            const letter = components.values[0]!.toUpperCase();

            if (this.guessed.has(letter)) {
                await components.followUp({
                    embeds: [{ description: this.loc.alreadyGuessed(letter), color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }

            this.guessed.add(letter);
            if (!this.word.includes(letter)) this.wrongCount++;

            // Check win condition
            const wordKnown = this.word.split("").every(l => this.guessed.has(l));
            if (wordKnown) {
                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)],
                });
                this.cleanup();
                return;
            }

            // Check loss condition
            if (this.wrongCount >= this.lifeCount) {
                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.lose(this.word), this.colors.lose, true)],
                });
                this.cleanup();
                return;
            }

            this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);
            this.collector?.resetTimer();

            // Pass turn to the other player
            this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
            const next = this.players[this.currentPlayer]!;

            await this.interaction.editReply({
                components: [this.buildContainer(this.loc.turn(next.username))],
            });
        } else if (components.isButton()) {
            //await components.deferUpdate();

            if (components.user.id !== player.id) {
                return void components.reply({
                    embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await components.showModal(this.buildModalWord());

            if (this.isModal) return;
            this.isModal = true;

            const modalSubmit = await components.awaitModalSubmit({ time: 60_000 }).catch(() => null);
            this.isModal = false;

            if (!modalSubmit) return;
            await modalSubmit.deferUpdate();

            const guess = modalSubmit.fields.getTextInputValue("value").toUpperCase().trim();
            if (guess === this.word) {
                // Correct full-word guess → win
                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)],
                });
                this.cleanup();
            } else {
                // Wrong full-word guess → penalise and switch turn
                this.wrongCount += 2;
                this.guessed.add(guess);

                if (this.wrongCount >= this.lifeCount) {
                    await this.interaction.editReply({
                        components: [this.buildContainer(this.loc.lose(this.word), this.colors.lose, true)],
                    });
                    this.cleanup();
                    return;
                }

                this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);
                this.collector?.resetTimer();

                this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
                const next = this.players[this.currentPlayer]!;

                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.turn(next.username))],
                });
            }
        }
    }

    /**
     * Builds the main game `ContainerBuilder` with the current game state.
     *
     * Displays:
     * - The hangman ASCII art stage
     * - The current life bar (hearts)
     * - The word progress (revealed letters and underscores)
     * - Incorrectly guessed letters
     * - A status message (e.g. whose turn it is, or the end result)
     * - Letter select menus and the full-word guess button (unless `disabled`)
     *
     * @param status - The status line shown at the bottom of the container.
     * @param color - Optional accent color override (defaults to `colors.play`).
     * @param disabled - If `true`, hides all interactive components (end state).
     * @returns A fully built `ContainerBuilder`.
     */
    private buildContainer(status: string, color?: number, disabled = false): ContainerBuilder {
        const livesLeft = this.lifeCount - this.wrongCount;
        const lives = "❤️".repeat(livesLeft) + "🖤".repeat(this.wrongCount);
        const wordLine = `\`${this.word
            .split("")
            .map(l => (this.guessed.has(l) ? l : "_"))
            .join(" ")}\``;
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
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId("hangman_guess")
                        .setLabel(this.loc.guessButton)
                        .setStyle(ButtonStyle.Primary)
                )
            );
        }
        return base;
    }

    /**
     * Builds a letter select menu for a subset of the alphabet.
     *
     * Already-guessed letters are filtered out. Returns `null` if all
     * letters in the subset have been guessed (menu would be empty).
     *
     * @param id - The custom ID of the select menu component.
     * @param placeholder - Placeholder text shown when no option is selected.
     * @param letters - A string of letters to include (e.g. `"ABCDEFGHIJKLM"`).
     * @returns An `ActionRowBuilder` containing the menu, or `null` if empty.
     */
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

    /**
     * Builds the modal used for full-word guesses.
     *
     * The modal contains a single paragraph text input (`customId: "value"`)
     * with a length constraint of 1–100 characters.
     *
     * @returns A fully configured `ModalBuilder`.
     */
    private buildModalWord() {
        const textInputWord = new TextInputBuilder()
            .setCustomId("value")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(100)
            .setMinLength(1);
        const labelWord = new LabelBuilder().setLabel(this.loc.modalLabel).setTextInputComponent(textInputWord);
        const modal = new ModalBuilder()
            .setTitle(this.loc.modalTitle)
            .setCustomId("hangman_mdl")
            .setLabelComponents(labelWord);
        return modal;
    }

    /**
     * Starts the game by sending the initial game state and attaching the collector.
     *
     * The collector listens for all message component interactions (select menus
     * and buttons) from the two registered players for up to 5 minutes.
     * On timeout, the game ends and reveals the word.
     *
     * @returns A promise that resolves once the game is initialised and the
     *          collector is active.
     */
    async launch(): Promise<void> {
        this.manager.cooldowns.replace(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        const message = await this.interaction.editReply({
            components: [this.buildContainer(this.loc.firstTurn(this.players[this.currentPlayer]!.username))],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            time: 300_000,
            filter: sel => {
                if (this.players.some(p => p.id === sel.user.id)) return true;
                sel.reply({
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (sel: StringSelectMenuInteraction | ModalSubmitInteraction | ButtonInteraction) =>
            this.handleComponents(sel)
        );

        this.collector.on("end", async (_, reason) => {
            if (reason === "time") {
                await this.interaction
                    .editReply({
                        components: [this.buildContainer(this.loc.timeout(this.word), this.colors.lose, true)],
                    })
                    .catch(() => {});
            }
        });
    }

    /**
     * Stops the active collector and clears the reference.
     *
     * Called internally when the game reaches a terminal state
     * (win, loss, or manual stop).
     */
    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }

        this.manager.cooldowns.delete(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`);
    }
}
