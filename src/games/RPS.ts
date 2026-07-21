import { Choice, GameNameType, type RPSOptions, type IGame, type GameLocale, type RPSLocale, type GameManagerType } from "@/structures/Types";

import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    ButtonInteraction,
    MessageFlags,
    Colors,
    RepliableInteraction,
    User,
    InteractionCollector,
} from "discord.js";

/**
 * Maps each {@link Choice} to the choice it defeats.
 *
 * @example
 * BEATS[Choice.Rock] === Choice.Scissors // true
 */
const BEATS: Record<Choice, Choice> = {
    [Choice.Rock]: Choice.Scissors,
    [Choice.Paper]: Choice.Rock,
    [Choice.Scissors]: Choice.Paper,
};

/** All available choices, used when randomly picking for a bot player. */
const CHOICES: Choice[] = [Choice.Rock, Choice.Paper, Choice.Scissors];

/**
 * Rock Paper Scissors game implementation for Discord using Components V2.
 *
 * Supports two human players, or one human vs a bot. Both players pick
 * simultaneously via buttons; the result is revealed once both choices
 * are registered. Bot players have their choice assigned automatically.
 *
 * @implements {IGame}
 *
 * @example
 * ```ts
 * const game = new RPS(interaction, {
 *   players: [userA, userB],
 *   lang: { title: "Rock Paper Scissors" },
 *   theme: {
 *     colors: { play: 0x5865f2, win: 0xffd700, draw: 0x808080 },
 *     emojis: { rock: "✊", paper: "🤚", scissors: "✌️" },
 *   },
 * });
 * await game.launch();
 * ```
 */
export default class RPS implements IGame {
    /** The name of the game */
    public readonly gameName = GameNameType.RPS;
    /** Manager of the game */
    private readonly manager: GameManagerType;
    /** The original interaction used to edit the game reply. */
    private interaction: RepliableInteraction;
    /** The two players participating in the game, as a fixed-size tuple. */
    private readonly players: [User, User];
    /** Accent colors for each game state (playing / win / draw). */
    private readonly colors: { play: number; win: number; draw: number };
    /** Emoji overrides for each choice, displayed on buttons and in the result. */
    private readonly emojis: Record<Choice, string>;
    /** Title displayed at the top of the game container. */
    private readonly title: string;
    /** Active locale strings for this game instance. */
    private readonly loc: RPSLocale;
    /** Localized labels for each choice, built from locale at construction. */
    private readonly labels: Record<Choice, string>;
    /** The active button collector. */
    private collector: InteractionCollector<ButtonInteraction> | null = null;
    /** The choices made by each player. `null` means the player has not chosen yet. Index 0 corresponds to `players[0]`, index 1 to `players[1]`.*/
    private choices: [Choice | null, Choice | null] = [null, null];
    /**
     * Serializes button handling one click at a time. Without this, two
     * players clicking within the same round-trip latency window run
     * {@link handleButton} concurrently: both read `this.choices` before
     * either has written to it, so the second click's "both chosen" check
     * can miss the first click's choice — the reply then race-condition
     * flips between the win reveal and the "waiting for choice" message
     * depending on which `editReply` lands last on Discord's side. Chaining
     * every collected click onto this queue guarantees each click's full
     * handling (including its own `editReply`) completes before the next
     * one starts.
     */
    private queue: Promise<void> = Promise.resolve();

    /**
     * Creates a new Rock Paper Scissors game instance.
     * @param manager - Manager of the game.
     * @param interaction - The repliable interaction that initiated the game.
     * @param options - Configuration options (players, lang, theme).
     * @param gameLocale - Locale strings for this game instance.
     */
    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: RPSOptions, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;

        this.loc = gameLocale.rps;
        this.labels = {
            [Choice.Rock]: this.loc.rock,
            [Choice.Paper]: this.loc.paper,
            [Choice.Scissors]: this.loc.scissors,
        };

        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            draw: theme.colors?.draw ?? 0x808080,
        };
        this.emojis = {
            rock: theme.emojis?.rock ?? "✊",
            paper: theme.emojis?.paper ?? "🤚",
            scissors: theme.emojis?.scissors ?? "✌️",
        };
        this.title = lang.title ?? this.loc.title;
    }

    /**
     * Starts the game by sending the initial container and attaching the collector.
     *
     * The collector listens for button interactions from the two registered players
     * for up to 2 minutes. On timeout, {@link handleEnd} is called to determine
     * the result based on who (if anyone) had already chosen.
     *
     * @returns A promise that resolves once the game is initialised and the
     *          collector is active.
     */
    async launch(): Promise<void> {
        this.manager.cooldowns.replace(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        const status = this.loc.makeChoice;
        const message = await this.interaction.editReply({
            components: [this.buildContainer(status, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300_000,
            filter: btn => {
                if (this.players.some(p => p.id === btn.user.id)) return true;
                btn.reply({
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (btn: ButtonInteraction) => {
            this.queue = this.queue.then(() => this.handleButton(btn)).catch(err => console.error("[RPS] Erreur lors du traitement d'un choix :", err));
        });
        this.collector.on("end", async (_, reason) => {
            if (reason === "time") return void (await this.handleEnd());
        });
    }

    /**
     * Handles a button interaction (a player making their choice).
     *
     * - Ignores repeated choices from the same player.
     * - Sends an ephemeral confirmation to the player who just chose.
     * - If the opponent is a bot and has not chosen yet, picks a random choice for them.
     * - Once both players have chosen, calls {@link resolve} to compute the result.
     *
     * @param components - The button interaction received from the collector.
     */
    private async handleButton(components: ButtonInteraction): Promise<void> {
        await components.deferUpdate();
        this.interaction = components;

        const idx = this.players.findIndex(p => p.id === components.user.id) as 0 | 1;

        if (this.choices[idx] !== null) {
            return void (await components.followUp({
                embeds: [{ description: this.loc.alreadyChose, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        const choice = components.customId.split("_")[1] as Choice;
        this.choices[idx] = choice;

        await components.followUp({
            embeds: [
                {
                    description: this.loc.chose(this.emojis[choice], this.labels[choice]),
                    color: this.colors.play,
                },
            ],
            flags: MessageFlags.Ephemeral,
        });

        // Auto-pick for bot opponents
        const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
        if (this.players[otherIdx].bot && this.choices[otherIdx] === null) {
            this.choices[otherIdx] = CHOICES[Math.floor(Math.random() * CHOICES.length)]!;
        }

        if (this.choices[0] !== null && this.choices[1] !== null) {
            return void (await this.resolve());
        } else {
            this.collector?.resetTimer();
            this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 120_000);

            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.waiting(this.players[idx].username), this.colors.play)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }
    }

    /**
     * Resolves the game once both players have made their choice.
     *
     * Computes the winner using the {@link BEATS} map, builds the result
     * message, updates the reply with disabled buttons, then calls
     * {@link cleanup} to stop the collector.
     */
    private async resolve(): Promise<void> {
        const [c1, c2] = this.choices as [Choice, Choice];
        const [p1, p2] = this.players;

        const reveal = `**${p1!.username}** → **${this.emojis[c1]} ${this.labels[c1]}**\n**${p2!.username}** → **${this.emojis[c2]} ${this.labels[c2]}**`;

        let status: string;
        let color: number;

        if (c1 === c2) {
            status = this.loc.tie(reveal);
            color = this.colors.draw;
        } else if (BEATS[c1] === c2) {
            status = this.loc.win(p1!.username, reveal);
            color = this.colors.win;
        } else {
            status = this.loc.win(p2!.username, reveal);
            color = this.colors.win;
        }

        await this.interaction.editReply({
            components: [this.buildContainer(status, color, true)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.cleanup();
    }

    /**
     * Handles the collector `end` event (timeout or manual stop).
     *
     * Awards a default win to whichever player had already chosen, or
     * declares a draw if neither had responded. Updates the reply with
     * disabled buttons and calls {@link cleanup}.
     */
    private async handleEnd(): Promise<void> {
        const [c1, c2] = this.choices;
        let status: string;
        let color: number;

        if (c1 && !c2) {
            status = this.loc.defaultWin(this.players[0]!.username);
            color = this.colors.win;
        } else if (!c1 && c2) {
            status = this.loc.defaultWin(this.players[1]!.username);
            color = this.colors.win;
        } else {
            status = this.loc.timeout;
            color = this.colors.draw;
        }

        await this.interaction
            .editReply({
                components: [this.buildContainer(status, color, true)],
                flags: MessageFlags.IsComponentsV2,
            })
            .catch(() => {});

        this.cleanup();
    }

    /**
     * Builds the game `ContainerBuilder` with the current state.
     *
     * Displays the title, the player matchup, a status line, and a row
     * of three choice buttons (Rock / Paper / Scissors). Buttons are
     * disabled when `disabled` is `true` (end state).
     *
     * @param status - The status line shown below the separator.
     * @param color - Accent color for the container border.
     * @param disabled - If `true`, all choice buttons are disabled. Defaults to `false`.
     * @returns A fully built `ContainerBuilder`.
     */
    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            ...CHOICES.map(c => new ButtonBuilder().setCustomId(`rps_${c}`).setLabel(this.labels[c]).setEmoji(this.emojis[c]).setStyle(ButtonStyle.Secondary).setDisabled(disabled))
        );

        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${p1.username}**  vs  **${p2.username}**`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addActionRowComponents(row);
    }

    /**
     * Stops the active collector and clears the reference.
     *
     * Called internally when the game reaches a terminal state
     * (win, draw, default win, or timeout). Safe to call multiple times.
     */
    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
        this.manager.cooldowns.delete(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`);
    }
}
