import { safeDeferUpdate, safeDiscordCall, safeReply } from "@/structures/Errors";
import { BaseGame } from "@/structures/BaseGame";
import { DiscordAction, GameNameType, type GameLocale, type GameManagerType, type HangmanLocale, type HangmanOptions } from "@/structures/Types";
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
    userMention,
    User,
    ModalBuilder,
    TextInputBuilder,
    TextInputStyle,
    LabelBuilder,
    ButtonBuilder,
    ButtonStyle,
    ButtonInteraction,
    ModalSubmitInteraction,
} from "discord.js";

/* Hard cap on the game's length, restarted after every guess like the idle timer. */
const GAME_TIME = 300_000;

export default class Hangman extends BaseGame {
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; lose: number };
    private readonly title: string;
    private readonly lifeCount: number;
    private readonly loc: HangmanLocale;
    private currentPlayer: 0 | 1 = 0;
    private readonly word: string;
    private readonly wordLetters: readonly string[];
    /* Letters and full words already tried (correct or not). */
    private readonly guessed = new Set<string>();
    private wrongCount = 0;
    private readonly turnTimeout: number;
    /* How long the game stays open without a guess: the first of the two collector timers to fire. */
    private readonly closeDelay: number;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: HangmanOptions, gameLocale: GameLocale) {
        super(GameNameType.Hangman, manager, interaction, `${options.players[0].id}-${options.players[1].id}-${GameNameType.Hangman}`, gameLocale);
        this.players = options.players;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.closeDelay = Math.min(this.turnTimeout, GAME_TIME);

        this.loc = gameLocale.hangman;

        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? manager.colors.play,
            win: theme.colors?.win ?? manager.colors.win,
            lose: theme.colors?.lose ?? manager.colors.end,
        };

        /* Range already checked by `gameCheck()`, before the invite is sent. */
        this.lifeCount = options.lifeCount ?? 6;

        this.title = options.lang?.title ?? this.loc.title;
        this.word = this.loc.words[Math.floor(Math.random() * this.loc.words.length)]!;
        this.wordLetters = this.word.split("");
    }

    /* Stage offset by lifeCount so shorter games start closer to the end of the art. */
    private getStage(): string {
        const startStage = Math.max(0, 9 - this.lifeCount);
        const index = startStage + this.wrongCount;
        return varHang.HANGMAN_STAGES[Math.min(index, 9)]!;
    }

    private async handleComponents(component: StringSelectMenuInteraction | ButtonInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;

        if (component.user.id !== player.id) {
            return void (await safeReply(component, {
                embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        if (component.isStringSelectMenu()) {
            if (!(await safeDeferUpdate(component, { game: this.gameName }))) return;

            return this.serialize(async () => {
                this.interaction = component;
                /* The turn may have moved on while the click was being acknowledged. */
                if (this.players[this.currentPlayer]!.id !== player.id) return void (await this.warn(component, this.loc.notYourTurn));

                const letter = component.values[0]!.toUpperCase();
                if (this.guessed.has(letter)) return void (await this.warn(component, this.loc.alreadyGuessed(letter)));

                this.guessed.add(letter);
                if (!this.word.includes(letter)) this.wrongCount++;

                if (this.wordLetters.every(l => this.guessed.has(l))) {
                    return void (await this.finish(this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)));
                }

                await this.nextTurnOrLose();
            });
        }

        await this.handleWordGuess(component, player);
    }

    /** Opens the "guess the word" modal and applies its answer. */
    private async handleWordGuess(component: ButtonInteraction, player: User): Promise<void> {
        /* A unique id per click: `awaitModalSubmit` listens client-wide, so it must only match this modal. */
        const modalId = `hangman_mdl_${component.id}`;

        /* `showModal` acknowledges the interaction: if that token is dead, there is no modal to wait for. */
        const shown = await safeDiscordCall(() => component.showModal(this.buildModalWord(modalId)), { action: DiscordAction.Reply, game: this.gameName });
        if (shown === null) return;

        const modalSubmit = await component.awaitModalSubmit({ time: 60_000, filter: i => i.customId === modalId }).catch(() => null);
        if (!modalSubmit) return;

        if (!(await safeDeferUpdate(modalSubmit, { game: this.gameName }))) return;
        await this.serialize(() => this.applyWordGuess(modalSubmit, player));
    }

    private async applyWordGuess(modalSubmit: ModalSubmitInteraction, player: User): Promise<void> {
        /* The turn may have moved on while the modal was open (`serialize` already skips an ended game). */
        if (this.players[this.currentPlayer]!.id !== player.id) return void (await this.warn(modalSubmit, this.loc.notYourTurn));

        const guess = modalSubmit.fields.getTextInputValue("value").toUpperCase().trim();
        if (guess === this.word) {
            return void (await this.finish(this.buildContainer(this.loc.win(player.username, this.word), this.colors.win, true)));
        }

        if (this.guessed.has(guess)) return void (await this.warn(modalSubmit, this.loc.alreadyGuessedWord(guess)));

        /* A wrong full-word guess costs two lives. */
        this.wrongCount = Math.min(this.wrongCount + 2, this.lifeCount);
        this.guessed.add(guess);

        await this.nextTurnOrLose();
    }

    /** Ends the game if the lives are gone, otherwise hands the turn to the other player. */
    private async nextTurnOrLose(): Promise<void> {
        if (this.wrongCount >= this.lifeCount) {
            return void (await this.finish(this.buildContainer(this.loc.lose(this.word), this.colors.lose, true)));
        }

        this.manager.cooldowns.reset(this.cooldownKey, 300_000);
        this.collector?.resetTimer();

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        await this.render(this.buildContainer(this.loc.turn(userMention(this.players[this.currentPlayer]!.id))));
    }

    private buildContainer(status: string, color?: number, disabled = false): ContainerBuilder {
        const livesLeft = this.lifeCount - this.wrongCount;
        const lives = "❤️".repeat(livesLeft) + "🖤".repeat(this.wrongCount);
        const wordLine = `\`${this.wordLetters.map(l => (this.guessed.has(l) ? l : "_")).join(" ")}\``;
        /* Full-word guesses are always wrong (a right one ends the game), even when they are a substring of the word. */
        const wrong = [...this.guessed].filter(g => g.length > 1 || !this.word.includes(g));
        const wrongLine = wrong.length ? this.loc.wrongLetters(wrong.join(", ")) : this.loc.noWrongLetters;

        const base = new ContainerBuilder()
            .setAccentColor(color ?? this.colors.play)
            .addTextDisplayComponents(text => text.setContent(`## ${this.title}`))
            .addTextDisplayComponents(text => text.setContent(this.getStage()))
            .addTextDisplayComponents(text => text.setContent(`${lives}\n\n${wordLine}`))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(wrongLine))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(disabled ? status : `${status}\n${this.closingLine(this.closeDelay)}`));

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

    /* Returns null when every letter in the subset has already been guessed (empty menu). */
    private buildLetterMenu(id: string, placeholder: string, letters: string): ActionRowBuilder<StringSelectMenuBuilder> | null {
        const available = letters.split("").filter(l => !this.guessed.has(l));
        if (available.length === 0) return null;

        const menu = new StringSelectMenuBuilder()
            .setCustomId(id)
            .setPlaceholder(placeholder)
            .addOptions(available.map(l => new StringSelectMenuOptionBuilder().setLabel(l).setValue(l)));

        return new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    }

    private buildModalWord(customId: string) {
        const textInputWord = new TextInputBuilder().setCustomId("value").setStyle(TextInputStyle.Paragraph).setMaxLength(50).setMinLength(1);
        const labelWord = new LabelBuilder().setLabel(this.loc.modalLabel).setTextInputComponent(textInputWord);
        return new ModalBuilder().setTitle(this.loc.modalTitle).setCustomId(customId).setLabelComponents(labelWord);
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 300_000);

        const message = await this.render(this.buildContainer(this.loc.firstTurn(userMention(this.players[this.currentPlayer]!.id))));
        if (!message) return void this.cleanup();

        this.bindCollector(
            message.createMessageComponentCollector({
                time: GAME_TIME,
                idle: this.turnTimeout,
                filter: this.onlyUsers(this.players, this.loc.notYourGame),
            }),
            (i: StringSelectMenuInteraction | ButtonInteraction) => this.handleComponents(i),
            () => this.buildContainer(this.loc.timeout(this.word), this.colors.lose, true)
        );
    }
}
