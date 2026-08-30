import { safeEdit, safeFollowUp, safeNotify, safeDeferUpdate, reportError } from "@/structures/Errors";
import { BotDifficulty, GameNameType, type TicTacToeOptions, type IGame, type GameLocale, type TicTacToeLocale, type GameManagerType } from "@/structures/Types";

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

// Cell indices in the flat 9-cell board:
// 0 | 1 | 2
// 3 | 4 | 5
// 6 | 7 | 8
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

// For each cell, the win lines passing through it, so the minimax only checks
// the lines affected by the last move instead of all 8.
const LINES_THROUGH: readonly (readonly [number, number, number])[][] = Array.from({ length: 9 }, (_, cell) => WIN_LINES.filter(line => line[0] === cell || line[1] === cell || line[2] === cell));

export default class TicTacToe implements IGame {
    public readonly gameName = GameNameType.TicTacToe;
    private readonly manager: GameManagerType;
    private interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: { p1: string; p2: string; empty: string };
    private readonly title: string;
    private readonly loc: TicTacToeLocale;
    private readonly difficulty: BotDifficulty;
    // 0 — empty, 1 — Player 1, 2 — Player 2.
    private readonly board = new Int8Array(9);
    private currentPlayer: 0 | 1;
    // Set once a win is detected, used to highlight the winning cells.
    private winLine: readonly [number, number, number] | null = null;
    private collector: InteractionCollector<ButtonInteraction> | null = null;
    private readonly turnTimeout: number;
    private readonly cooldownKey: string;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: TicTacToeOptions, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;
        this.cooldownKey = `${this.players[0].id}-${this.players[1].id}-${this.gameName}`;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.difficulty = options.difficulty ?? BotDifficulty.Hard;
        this.loc = gameLocale.tictactoe;
        const theme = options.theme;
        this.colors = {
            play: theme?.colors?.play ?? 0x5865f2,
            win: theme?.colors?.win ?? 0xffd700,
            draw: theme?.colors?.draw ?? 0x808080,
        };
        this.emojis = {
            p1: theme?.emojis?.player1 ?? "❌",
            p2: theme?.emojis?.player2 ?? "⭕",
            empty: theme?.emojis?.empty ?? "⬜",
        };
        this.title = options.lang?.title ?? this.loc.title;
    }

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

    private isDraw(): boolean {
        return this.board.every(c => c !== 0);
    }

    private createButtons(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
        const rows: ActionRowBuilder<ButtonBuilder>[] = [];
        for (let r = 0; r < 3; r++) {
            const row = new ActionRowBuilder<ButtonBuilder>();
            for (let c = 0; c < 3; c++) {
                const i = r * 3 + c;
                const cell = this.board[i]!;
                const win = this.winLine?.includes(i as never) ?? false;

                const emoji = cell === 1 ? this.emojis.p1 : cell === 2 ? this.emojis.p2 : this.emojis.empty;
                const style = win ? ButtonStyle.Success : cell === 1 ? ButtonStyle.Primary : cell === 2 ? ButtonStyle.Danger : ButtonStyle.Secondary;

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

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${this.emojis.p1} **${p1!.username}**  vs  ${this.emojis.p2} **${p2!.username}**`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addActionRowComponents(...this.createButtons(disabled));
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 300_000);

        const first = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
        const status = this.loc.turn(emoji, first.username);

        const message = await this.edit({
            components: [this.buildContainer(status, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        if (!message) return void this.cleanup();

        this.collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300_000,
            idle: this.turnTimeout,
            filter: btn => {
                if (this.players.some(p => p.id === btn.user.id)) return true;
                safeNotify(btn, {
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (btn: ButtonInteraction) => void this.handleButton(btn).catch(error => this.report(error)));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time" || reason === "idle") {
                try {
                    await this.edit({
                        components: [this.buildContainer(this.loc.timeout, this.colors.draw, true)],
                        flags: MessageFlags.IsComponentsV2,
                    });
                } catch (error) {
                    this.report(error);
                }
            }
        });

        if (first.bot) setTimeout(() => void this.playBotMove().catch(error => this.report(error)), 800);
    }

    private async handleButton(components: ButtonInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;
        // A dead interaction token cannot be acknowledged: skip this move.
        if (!(await safeDeferUpdate(components, { game: this.gameName }))) return;
        this.interaction = components;

        if (components.user.id !== player.id) {
            return void (await this.followUp(components, {
                embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        const cell = Number(components.customId.replace("ttt_", ""));
        if (this.board[cell] !== 0) {
            return void this.followUp(components, {
                embeds: [{ description: this.loc.cellTaken, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        this.board[cell] = this.currentPlayer + 1;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            return void (await this.edit({
                components: [this.buildContainer(this.loc.win(emoji, player.username), this.colors.win, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        if (this.isDraw()) {
            this.cleanup();
            return void (await this.edit({
                components: [this.buildContainer(this.loc.draw, this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 300_000);

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.edit({
            components: [this.buildContainer(this.loc.turn(emoji, next.username), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        if (next.bot) setTimeout(() => void this.playBotMove().catch(error => this.report(error)), 800);
    }

    private async playBotMove(): Promise<void> {
        const cell = this.getBotCell();
        this.board[cell] = (this.currentPlayer + 1) as 1 | 2;
        const player = this.players[this.currentPlayer]!;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            return void (await this.edit({
                components: [this.buildContainer(this.loc.win(emoji, player.username), this.colors.win, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        if (this.isDraw()) {
            this.cleanup();
            return void (await this.edit({
                components: [this.buildContainer(this.loc.draw, this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            }));
        }

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 300_000);

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.edit({
            components: [this.buildContainer(this.loc.turn(emoji, next.username), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    private getBotCell(): number {
        const empty: number[] = [];
        for (let i = 0; i < 9; i++) if (this.board[i] === 0) empty.push(i);

        const randomCell = () => empty[Math.floor(Math.random() * empty.length)]!;

        if (this.difficulty === BotDifficulty.Easy) return randomCell();

        const optimalChance = this.difficulty === BotDifficulty.Normal ? 0.5 : this.difficulty === BotDifficulty.Hard ? 0.8 : 1;
        if (Math.random() > optimalChance) return randomCell();

        // Every opening leads to a draw under perfect play, so skip the full search and take the centre.
        if (empty.length === 9) return 4;

        const botPiece = (this.currentPlayer + 1) as 1 | 2;
        let bestScore = -Infinity;
        let bestCell = empty[0]!;
        for (const i of empty) {
            this.board[i] = botPiece;
            const s = this.minimax(i, botPiece, false, botPiece, empty.length - 1, 9, -Infinity, Infinity);
            this.board[i] = 0;
            if (s > bestScore) {
                bestScore = s;
                bestCell = i;
            }
        }
        return bestCell;
    }

    private isWinningMove(cell: number, piece: number): boolean {
        for (const [a, b, c] of LINES_THROUGH[cell]!) {
            if (this.board[a] === piece && this.board[b] === piece && this.board[c] === piece) return true;
        }
        return false;
    }

    // Depth-weighted minimax with alpha-beta pruning: win → +depth, loss → -depth, draw → 0,
    // so the bot prefers faster wins and slower losses.
    private minimax(lastMove: number, lastPiece: 1 | 2, isMax: boolean, botPiece: 1 | 2, movesLeft: number, depth: number, alpha: number, beta: number): number {
        if (this.isWinningMove(lastMove, lastPiece)) return lastPiece === botPiece ? depth : -depth;
        if (movesLeft === 0) return 0;

        const piece: 1 | 2 = isMax ? botPiece : ((3 - botPiece) as 1 | 2);

        if (isMax) {
            let best = -Infinity;
            for (let i = 0; i < 9; i++) {
                if (this.board[i] !== 0) continue;
                this.board[i] = piece;
                best = Math.max(best, this.minimax(i, piece, false, botPiece, movesLeft - 1, depth - 1, alpha, beta));
                this.board[i] = 0;
                alpha = Math.max(alpha, best);
                if (beta <= alpha) break;
            }
            return best;
        }

        let best = Infinity;
        for (let i = 0; i < 9; i++) {
            if (this.board[i] !== 0) continue;
            this.board[i] = piece;
            best = Math.min(best, this.minimax(i, piece, true, botPiece, movesLeft - 1, depth - 1, alpha, beta));
            this.board[i] = 0;
            beta = Math.min(beta, best);
            if (beta <= alpha) break;
        }
        return best;
    }

    /** `editReply` on the game message, guarded by the library error handler. Resolves to `null` when the message is gone. */
    private edit(options: Parameters<typeof safeEdit>[1]) {
        return safeEdit(this.interaction, options, { game: this.gameName });
    }

    /** `followUp` guarded by the library error handler. */
    private followUp(interaction: Parameters<typeof safeFollowUp>[0], options: Parameters<typeof safeFollowUp>[1]) {
        return safeFollowUp(interaction, options, { game: this.gameName });
    }

    /** Reports an error raised from a collector or the bot move timer — nothing can `await` those. */
    private report(error: unknown): void {
        reportError(error, { game: this.gameName });
    }

    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
        this.manager.cooldowns.delete(this.cooldownKey);
    }
}
