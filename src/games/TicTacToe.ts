import { safeDeferUpdate } from "@/structures/Errors";
import { BaseGame } from "@/structures/BaseGame";
import { BotDifficulty, GameNameType, type TicTacToeOptions, type GameLocale, type TicTacToeLocale, type GameManagerType } from "@/structures/Types";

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
    RepliableInteraction,
    User,
} from "discord.js";

/*
 * Cell indices in the flat 9-cell board:
 * 0 | 1 | 2
 * 3 | 4 | 5
 * 6 | 7 | 8
 */
const WIN_LINES = [
    [0, 1, 2],
    [3, 4, 5],
    [6, 7, 8] /* rows */,
    [0, 3, 6],
    [1, 4, 7],
    [2, 5, 8] /* columns */,
    [0, 4, 8],
    [2, 4, 6] /* diagonals */,
] as const;

/*
 * For each cell, the win lines passing through it, so the minimax only checks
 * the lines affected by the last move instead of all 8.
 */
const LINES_THROUGH: readonly (readonly [number, number, number])[][] = Array.from({ length: 9 }, (_, cell) => WIN_LINES.filter(line => line[0] === cell || line[1] === cell || line[2] === cell));

const BOT_DELAY = 800;
/* Hard cap on the game's length, restarted after every move like the idle timer. */
const GAME_TIME = 300_000;

export default class TicTacToe extends BaseGame {
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: { p1: string; p2: string; empty: string };
    private readonly title: string;
    private readonly loc: TicTacToeLocale;
    private readonly difficulty: BotDifficulty;
    /* 0: empty, 1: Player 1, 2: Player 2. */
    private readonly board = new Int8Array(9);
    private currentPlayer: 0 | 1;
    /* Set once a win is detected, used to highlight the winning cells. */
    private winLine: readonly [number, number, number] | null = null;
    private readonly turnTimeout: number;
    /* How long the game stays open without a move: the first of the two collector timers to fire. */
    private readonly closeDelay: number;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: TicTacToeOptions, gameLocale: GameLocale) {
        super(GameNameType.TicTacToe, manager, interaction, `${options.players[0].id}-${options.players[1].id}-${GameNameType.TicTacToe}`, gameLocale);
        this.players = options.players;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.closeDelay = Math.min(this.turnTimeout, GAME_TIME);
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.difficulty = options.difficulty ?? BotDifficulty.Hard;
        this.loc = gameLocale.tictactoe;
        const theme = options.theme;
        this.colors = {
            play: theme?.colors?.play ?? manager.colors.play,
            win: theme?.colors?.win ?? manager.colors.win,
            draw: theme?.colors?.draw ?? manager.colors.end,
        };
        this.emojis = {
            p1: theme?.emojis?.player1 ?? "❌",
            p2: theme?.emojis?.player2 ?? "⭕",
            empty: theme?.emojis?.empty ?? "⬜",
        };
        this.title = options.lang?.title ?? this.loc.title;
    }

    private get currentEmoji(): string {
        return this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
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
                const win = this.winLine?.includes(i) ?? false;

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
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${this.emojis.p1} **${p1.username}**  vs  ${this.emojis.p2} **${p2.username}**`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(disabled ? status : `${status}\n${this.closingLine(this.closeDelay)}`))
            .addActionRowComponents(...this.createButtons(disabled));
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 300_000);

        const first = this.players[this.currentPlayer]!;
        const message = await this.render(this.buildContainer(this.loc.turn(this.currentEmoji, first.username), this.colors.play));
        if (!message) return void this.cleanup();

        this.bindCollector(
            message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: GAME_TIME,
                idle: this.turnTimeout,
                filter: this.onlyUsers(this.players, this.loc.notYourGame),
            }),
            (btn: ButtonInteraction) => this.handleButton(btn),
            () => this.buildContainer(this.loc.timeout, this.colors.draw, true)
        );

        if (first.bot) this.scheduleBotMove();
    }

    private async handleButton(component: ButtonInteraction): Promise<void> {
        if (!(await safeDeferUpdate(component, { game: this.gameName }))) return;

        await this.serialize(async () => {
            this.interaction = component;

            if (component.user.id !== this.players[this.currentPlayer]!.id) return void (await this.warn(component, this.loc.notYourTurn));

            const cell = Number(component.customId.replace("ttt_", ""));
            if (this.board[cell] !== 0) return void (await this.warn(component, this.loc.cellTaken));

            await this.applyMove(cell);
        });
    }

    private scheduleBotMove(): void {
        setTimeout(() => {
            /* The game may have timed out while the bot was "thinking". */
            if (this.ended) return;
            void this.serialize(() => this.applyMove(this.getBotCell())).catch(error => this.report(error));
        }, BOT_DELAY);
    }

    /** Plays `cell` for the current player, then ends the game or hands the turn over. */
    private async applyMove(cell: number): Promise<void> {
        const player = this.players[this.currentPlayer]!;
        this.board[cell] = this.currentPlayer + 1;

        if (this.checkWin()) return void (await this.finish(this.buildContainer(this.loc.win(this.currentEmoji, player.username), this.colors.win, true)));
        if (this.isDraw()) return void (await this.finish(this.buildContainer(this.loc.draw, this.colors.draw, true)));

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 300_000);

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;

        await this.render(this.buildContainer(this.loc.turn(this.currentEmoji, next.username), this.colors.play));

        if (next.bot) this.scheduleBotMove();
    }

    private getBotCell(): number {
        const empty: number[] = [];
        for (let i = 0; i < 9; i++) if (this.board[i] === 0) empty.push(i);

        const randomCell = () => empty[Math.floor(Math.random() * empty.length)]!;

        if (this.difficulty === BotDifficulty.Easy) return randomCell();

        const optimalChance = this.difficulty === BotDifficulty.Normal ? 0.5 : this.difficulty === BotDifficulty.Hard ? 0.8 : 1;
        if (Math.random() > optimalChance) return randomCell();

        /* Every opening leads to a draw under perfect play, so skip the full search and take the centre. */
        if (empty.length === 9) return 4;

        const botPiece = this.currentPlayer === 0 ? 1 : 2;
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

    /*
     * Depth-weighted minimax with alpha-beta pruning: win → +depth, loss → -depth, draw → 0,
     * so the bot prefers faster wins and slower losses.
     */
    private minimax(lastMove: number, lastPiece: 1 | 2, isMax: boolean, botPiece: 1 | 2, movesLeft: number, depth: number, alpha: number, beta: number): number {
        if (this.isWinningMove(lastMove, lastPiece)) return lastPiece === botPiece ? depth : -depth;
        if (movesLeft === 0) return 0;

        const piece: 1 | 2 = isMax ? botPiece : botPiece === 1 ? 2 : 1;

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
}
