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
    ModalBuilder,
    TextDisplayBuilder,
    TextInputBuilder,
    TextInputStyle,
    LabelBuilder,
    ButtonBuilder,
    ButtonStyle,
    ButtonInteraction,
    InteractionCollector,
    ModalSubmitInteraction,
} from "discord.js";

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
 *   lang: { title: "Hangman" },
 *   theme: { colors: { play: 0x5865f2, win: 0xffd700, lose: 0x808080 } },
 * });
 * await game.launch();
 * ```
 */
export default class Hangman implements IGame {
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

    /** Index of the player whose turn it currently is (0 or 1). */
    private currentPlayer: 0 | 1 = 0;

    /** The secret word to guess, randomly selected from the word list. */
    private readonly word: string;

    /** Set of letters already guessed (correct or not). */
    private readonly guessed = new Set<string>();

    /** Current number of wrong letter guesses. */
    private wrongCount = 0;

    /**
     * The active component collector. Stored so it can be stopped early
     * (e.g. on win, loss, or cleanup).
     */
    private collector: InteractionCollector<any> | null = null;

    /**
     * Creates a new Hangman game instance.
     *
     * @param interaction - The repliable interaction that initiated the game.
     * @param options - Configuration options (players, lifeCount, lang, theme).
     * @throws {Error} If `lifeCount` is >= 10.
     */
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
        this.collector?.resetTimer();
        const player = this.players[this.currentPlayer]!;

        if (components.isStringSelectMenu()) {
            // ── Letter guess ──────────────────────────────────────────────

            if (components.user.id !== player.id) {
                return void components.followUp({
                    embeds: [{ description: "> `❌` Ce n'est pas ton tour.", color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await components.deferUpdate();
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

            // Check win condition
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

            // Check loss condition
            if (this.wrongCount >= this.lifeCount) {
                await this.interaction.editReply({
                    components: [
                        this.buildContainer(
                            `> \`💀\` **Perdu !** Le mot était **${this.word}**.`,
                            this.colors.lose,
                            true
                        ),
                    ],
                });
                this.cleanup();
                return;
            }

            // Pass turn to the other player
            this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
            const next = this.players[this.currentPlayer]!;

            await this.interaction.editReply({
                components: [this.buildContainer(`Tour de **${next.username}** — Bonne chance !`)],
            });
        } else if (components.isButton()) {
            // ── Full-word guess via modal ──────────────────────────────────

            if (components.user.id !== player.id) {
                return void components.reply({
                    embeds: [{ description: "> `❌` Ce n'est pas ton tour.", color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
            }

            await components.showModal(this.buildModalWord());

            // Wait up to 60s for the player to submit the modal
            const modalSubmit = await components
                .awaitModalSubmit({ time: 60_000 })
                .catch(() => null);

            if (!modalSubmit) return; // Player dismissed or timed out

            const guess = modalSubmit.fields.getTextInputValue("value").toUpperCase().trim();
            await modalSubmit.deferUpdate();

            if (guess === this.word) {
                // Correct full-word guess → win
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
            } else {
                // Wrong full-word guess → penalise and switch turn
                this.wrongCount++;

                if (this.wrongCount >= this.lifeCount) {
                    await this.interaction.editReply({
                        components: [
                            this.buildContainer(
                                `> \`💀\` **Perdu !** Le mot était **${this.word}**.`,
                                this.colors.lose,
                                true
                            ),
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
            base.addActionRowComponents(
                new ActionRowBuilder<ButtonBuilder>().addComponents(
                    new ButtonBuilder()
                        .setCustomId("hangman_guess")
                        .setLabel("Guess the word")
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
        const labelWord = new LabelBuilder().setLabel("Guess the word").setTextInputComponent(textInputWord);
        const modal = new ModalBuilder()
            .setTitle("Hello World")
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
        const message = await this.interaction.editReply({
            components: [
                this.buildContainer(`Tour de **${this.players[this.currentPlayer]!.username}** — Devinez le mot !`),
            ],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            time: 300_000,
            filter: sel => {
                if (this.players.some(p => p.id === sel.user.id)) return true;
                sel.reply({
                    embeds: [{ description: "> `❌` Ce n'est pas ta partie.", color: Colors.Red }],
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

    /**
     * Stops the active collector and clears the reference.
     *
     * Called internally when the game reaches a terminal state
     * (win, loss, or manual stop). Safe to call multiple times.
     */
    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
    }
}