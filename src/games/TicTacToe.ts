import { BotDifficulty, GameNameType } from "@/structures/Types";
import type { TicTacToeOptions, IGame } from "@/structures/Types";
import type { GameLocale, TicTacToeLocale } from "@/locales";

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
import { GameManager } from "@/structures/GameManager";

/**
 * The 8 winning combinations for a 3×3 Tic-Tac-Toe board,
 * expressed as index triplets in the flat 9-cell array.
 *
 * Layout:
 * ```
 * 0 | 1 | 2
 * 3 | 4 | 5
 * 6 | 7 | 8
 * ```
 */
const WIN_LINES = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8], // rows
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8], // columns
    [0, 4, 8],
    [2, 4, 6], // diagonals
] as const;

/**
 * Tic-Tac-Toe game implementation for Discord using Components V2.
 *
 * Supports two human players, or one human vs a bot. The first player
 * is chosen randomly at game start. The bot supports two difficulty levels:
 * - **Easy** — picks a random empty cell.
 * - **Hard** — uses a perfect minimax algorithm (unbeatable).
 *
 * @implements {IGame}
 *
 * @example
 * ```ts
 * const game = new TicTacToe(interaction, {
 *   players: [userA, userB],
 *   difficulty: BotDifficulty.Hard,
 *   lang: { title: "Tic-Tac-Toe" },
 *   theme: {
 *     colors: { play: 0x5865f2, win: 0xffd700, draw: 0x808080 },
 *     emojis: { player1: "❌", player2: "⭕", empty: "⬜" },
 *   },
 * });
 * await game.launch();
 * ```
 */
export default class TicTacToe implements IGame {
    public readonly gameName = GameNameType.TicTacToe;

    private readonly manager: GameManager;
    /** The original interaction used to edit the game reply. */
    private readonly interaction: RepliableInteraction;

    /** The two players participating in the game, as a fixed-size tuple. */
    private readonly players: [User, User];

    /** Accent colors for each game state (playing / win / draw). */
    private readonly colors: { play: number; win: number; draw: number };

    /** Emoji overrides for each cell state (player 1 / player 2 / empty). */
    private readonly emojis: { p1: string; p2: string; empty: string };

    /** Title displayed at the top of the game container. */
    private readonly title: string;

    /** Active locale strings for this game instance. */
    private readonly loc: TicTacToeLocale;

    /**
     * Difficulty level used when one of the players is a bot.
     * Defaults to {@link BotDifficulty.Hard}.
     */
    private readonly difficulty: BotDifficulty;

    /**
     * Flat 9-cell representation of the board.
     * - `0` — empty
     * - `1` — Player 1
     * - `2` — Player 2
     */
    private readonly board = new Int8Array(9);

    /** Index of the player whose turn it currently is (0 or 1). Randomised at construction. */
    private currentPlayer: 0 | 1;

    /**
     * The winning line (three cell indices) after a win is detected,
     * or `null` if the game is still in progress or ended in a draw.
     * Used to highlight winning cells with a different button style.
     */
    private winLine: readonly [number, number, number] | null = null;

    /**
     * The active button collector. Stored so it can be stopped early
     * (e.g. on win, draw, or timeout).
     */
    private collector: InteractionCollector<ButtonInteraction> | null = null;

    /**
     * Creates a new Tic-Tac-Toe game instance.
     *
     * @param interaction - The repliable interaction that initiated the game.
     * @param options - Configuration options (players, difficulty, lang, theme).
     */
    constructor(
        manager: GameManager,
        interaction: RepliableInteraction,
        options: TicTacToeOptions,
        gameLocale: GameLocale
    ) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.difficulty = options.difficulty ?? BotDifficulty.Hard;
        this.loc = gameLocale.tictactoe;
        const t = options.theme;
        this.colors = {
            play: t?.colors?.play ?? 0x5865f2,
            win: t?.colors?.win ?? 0xffd700,
            draw: t?.colors?.draw ?? 0x808080,
        };
        this.emojis = {
            p1: t?.emojis?.player1 ?? "❌",
            p2: t?.emojis?.player2 ?? "⭕",
            empty: t?.emojis?.empty ?? "⬜",
        };
        this.title = options.lang?.title ?? this.loc.title;
    }

    /**
     * Checks whether the current board state contains a winning combination.
     *
     * Iterates over {@link WIN_LINES} and returns `true` as soon as a line
     * is found where all three cells share the same non-zero value.
     * Sets {@link winLine} to the matching triplet for visual highlighting.
     *
     * @returns `true` if a player has won, `false` otherwise.
     */
    private checkWin(): boolean {
        for (const line of WIN_LINES) {
            const [a, b, c] = line;
            if (this.board[a] !== 0 && this.board[a] === this.board[b] && this.board[b] === this.board[c]) {
                this.winLine = line;
                return true;
            }
        }
        return false;
    }

    /**
     * Checks whether the board is fully occupied with no winner (draw).
     *
     * @returns `true` if all 9 cells are filled and no win was detected.
     */
    private isDraw(): boolean {
        return this.board.every(c => c !== 0);
    }

    /**
     * Builds the three rows of 3×3 board buttons reflecting the current board state.
     *
     * Button appearance per cell:
     * - **Empty** — `empty` emoji, Secondary style, enabled (unless `disabled`).
     * - **Player 1** — `p1` emoji, Primary style, always disabled.
     * - **Player 2** — `p2` emoji, Danger style, always disabled.
     * - **Winning cell** — `p1` emoji, Success style, always disabled.
     *
     * @param disabled - If `true`, all buttons are disabled (end state). Defaults to `false`.
     * @returns An array of three `ActionRowBuilder` instances, one per board row.
     */
    private createButtons(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
        const rows: ActionRowBuilder<ButtonBuilder>[] = [];
        for (let r = 0; r < 3; r++) {
            const row = new ActionRowBuilder<ButtonBuilder>();
            for (let c = 0; c < 3; c++) {
                const i = r * 3 + c;
                const cell = this.board[i]!;
                const win = this.winLine?.includes(i as never) ?? false;

                const emoji = win || cell === 1 ? this.emojis.p1 : cell === 2 ? this.emojis.p2 : this.emojis.empty;
                const style = win
                    ? ButtonStyle.Success
                    : cell === 1
                      ? ButtonStyle.Primary
                      : cell === 2
                        ? ButtonStyle.Danger
                        : ButtonStyle.Secondary;

                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`ttt_${i}`)
                        .setEmoji(emoji)
                        .setStyle(style)
                        .setDisabled(disabled || cell !== 0)
                );
            }
            rows.push(row);
        }
        return rows;
    }

    /**
     * Builds the game `ContainerBuilder` with the current state.
     *
     * Displays the title, the player matchup with their emojis, a status
     * line, and the 3×3 button grid.
     *
     * @param status - The status line shown below the separator.
     * @param color - Accent color for the container border.
     * @param disabled - If `true`, all board buttons are disabled. Defaults to `false`.
     * @returns A fully built `ContainerBuilder`.
     */
    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${this.emojis.p1} **${p1!.username}**  vs  ${this.emojis.p2} **${p2!.username}**`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addActionRowComponents(...this.createButtons(disabled));
    }

    /**
     * Starts the game by sending the initial container and attaching the collector.
     *
     * The first player is chosen randomly at construction. If that player is a
     * bot, the first move is triggered automatically after an 800ms delay.
     *
     * The collector listens for button interactions from the two registered players
     * for up to 5 minutes. On timeout, the board is frozen with a "Time's up" message.
     *
     * @returns A promise that resolves once the game is initialised and the
     *          collector is active.
     */
    async launch(): Promise<void> {
        this.manager.cooldowns.replace(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        const first = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
        const status = this.loc.turn(emoji, first.username);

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

        this.collector.on("collect", (btn: ButtonInteraction) => this.handleButton(btn));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time") {
                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.timeout, this.colors.draw, true)],
                    flags: MessageFlags.IsComponentsV2,
                });
            }
        });

        if (first.bot) setTimeout(() => this.playBotMove().catch(() => {}), 800);
    }

    /**
     * Handles a button interaction (a human player claiming a cell).
     *
     * - Rejects interactions from the player whose turn it is not.
     * - Rejects clicks on already-occupied cells.
     * - Updates the board, then checks for a win or draw.
     * - On a normal move, passes the turn and triggers a bot move if needed.
     *
     * @param components - The button interaction received from the collector.
     */
    private async handleButton(components: ButtonInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;
        await components.deferUpdate();

        if (components.user.id !== player.id) {
            return void (await components.followUp({
                embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        const cell = Number(components.customId.replace("ttt_", ""));
        if (this.board[cell] !== 0) {
            return void components.followUp({
                embeds: [{ description: this.loc.cellTaken, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        this.board[cell] = (this.currentPlayer + 1) as 1 | 2;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.win(emoji, player.username), this.colors.win, true)],
            }));
        }

        if (this.isDraw()) {
            this.cleanup();
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.draw, this.colors.draw, true)],
            }));
        }

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.interaction.editReply({
            components: [this.buildContainer(this.loc.turn(emoji, next.username), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        if (next.bot) setTimeout(() => this.playBotMove().catch(() => {}), 800);
    }

    /**
     * Executes the bot's move and updates the game state.
     *
     * Picks a cell via {@link getBotCell}, writes it to the board, then
     * checks for win or draw. On a normal move, passes the turn back to
     * the human player. The 800ms delay in callers simulates thinking time.
     */
    private async playBotMove(): Promise<void> {
        const cell = this.getBotCell();
        this.board[cell] = (this.currentPlayer + 1) as 1 | 2;
        const player = this.players[this.currentPlayer]!;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.win(emoji, player.username), this.colors.win, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        if (this.isDraw()) {
            this.cleanup();
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.draw, this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.interaction.editReply({
            components: [this.buildContainer(this.loc.turn(emoji, next.username), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    /**
     * Selects the cell index the bot will play, based on {@link difficulty}.
     *
     * - **Easy** — picks uniformly at random among empty cells.
     * - **Hard** — runs a full minimax search. The 3×3 grid has at most 9!
     *   leaf nodes, so no depth limit or alpha-beta pruning is needed.
     *
     * @returns The index (0–8) of the chosen cell.
     */
    private getBotCell(): number {
        if (this.difficulty === BotDifficulty.Easy) {
            const empty = Array.from({ length: 9 }, (_, i) => i).filter(i => this.board[i] === 0);
            return empty[Math.floor(Math.random() * empty.length)]!;
        }

        const botPiece = (this.currentPlayer + 1) as 1 | 2;
        let bestScore = -Infinity,
            bestCell = -1;
        for (let i = 0; i < 9; i++) {
            if (this.board[i] !== 0) continue;
            this.board[i] = botPiece;
            const s = this.minimax(false, botPiece, 9);
            this.board[i] = 0;
            if (s > bestScore) {
                bestScore = s;
                bestCell = i;
            }
        }
        return bestCell;
    }

    /**
     * Recursive minimax evaluation of a board state.
     *
     * Scores are depth-weighted so the bot prefers faster wins and
     * slower losses:
     * - **Win** → `+depth`
     * - **Loss** → `-depth`
     * - **Draw** → `0`
     *
     * @param isMax - `true` when it is the bot's turn (maximising), `false` for the opponent.
     * @param botPiece - The piece value (1 or 2) assigned to the bot.
     * @param depth - Remaining search depth (decremented each recursive call).
     * @returns The heuristic score of the current board position.
     */
    private minimax(isMax: boolean, botPiece: 1 | 2, depth: number): number {
        const winner = this.getWinner();
        if (winner === botPiece) return depth;
        if (winner !== null) return -depth;
        if (this.board.every(c => c !== 0)) return 0;

        const piece: 1 | 2 = isMax ? botPiece : ((3 - botPiece) as 1 | 2);
        let best = isMax ? -Infinity : Infinity;

        for (let i = 0; i < 9; i++) {
            if (this.board[i] !== 0) continue;
            this.board[i] = piece;
            const s = this.minimax(!isMax, botPiece, depth - 1);
            this.board[i] = 0;
            best = isMax ? Math.max(best, s) : Math.min(best, s);
        }
        return best;
    }

    /**
     * Returns the winning piece value (1 or 2) without modifying {@link winLine}.
     *
     * Used internally by {@link minimax} where mutating `winLine` would
     * corrupt the visual state of the real board.
     *
     * @returns `1` if Player 1 has a winning line, `2` if Player 2 does,
     *          or `null` if there is no winner yet.
     */
    private getWinner(): 1 | 2 | null {
        for (const [a, b, c] of WIN_LINES) {
            if (this.board[a] !== 0 && this.board[a] === this.board[b] && this.board[b] === this.board[c]) {
                return this.board[a] as 1 | 2;
            }
        }
        return null;
    }

    /**
     * Stops the active collector and clears the reference.
     *
     * Called internally when the game reaches a terminal state
     * (win, draw, or timeout). Safe to call multiple times.
     */
    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
        this.manager.cooldowns.delete(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`);
    }
}
