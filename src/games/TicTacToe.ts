import { BotDifficulty } from "../structures/Types";
import type { TicTacToeOptions, IGame } from "../structures/Types";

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

// The 8 winning combinations (indices in the flat 3×3 array)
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

export default class TicTacToe implements IGame {
    private readonly interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: { p1: string; p2: string; empty: string };
    private readonly title: string;
    private readonly difficulty: BotDifficulty;

    private readonly board = new Int8Array(9); // 0=empty, 1=P1, 2=P2
    private currentPlayer: 0 | 1;
    private winLine: readonly [number, number, number] | null = null;

    private collector: InteractionCollector<ButtonInteraction> | null = null;

    constructor(interaction: RepliableInteraction, options: TicTacToeOptions) {
        this.interaction = interaction;
        this.players = options.players;
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.difficulty = options.difficulty ?? BotDifficulty.Hard;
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
        this.title = options.lang?.title ?? "Tic-Tac-Toe";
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

    async launch(): Promise<void> {
        const first = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
        const status = `${emoji} **${first.username}**'s turn`;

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
                    embeds: [{ description: "❌ You are not part of this game.", color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (btn: ButtonInteraction) => this.handleButton(btn));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time") {
                await this.interaction.editReply({
                    components: [this.buildContainer("⏱️ Time's up.", this.colors.draw, true)],
                    flags: MessageFlags.IsComponentsV2,
                });
            }
        });

        if (first.bot) setTimeout(() => this.playBotMove().catch(() => {}), 800);
    }

    private async handleButton(components: ButtonInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;
        await components.deferUpdate();

        if (components.user.id !== player.id) {
            return void components.followUp({
                embeds: [{ description: "❌ It's not your turn.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        const cell = Number(components.customId.replace("ttt_", ""));
        if (this.board[cell] !== 0) {
            return void components.followUp({
                embeds: [{ description: "❌ This cell is already taken.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        this.board[cell] = (this.currentPlayer + 1) as 1 | 2;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            return void this.interaction.editReply({
                components: [
                    this.buildContainer(`> \`🏆\` ${emoji} **${player.username}** won !`, this.colors.win, true),
                ],
            });
        }

        if (this.isDraw()) {
            this.cleanup();
            return void this.interaction.editReply({
                components: [this.buildContainer("🤝 **Draw !**", this.colors.draw, true)],
            });
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.interaction.editReply({
            components: [this.buildContainer(`${emoji} **${next.username}**'s turn`, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        if (next.bot) setTimeout(() => this.playBotMove().catch(() => {}), 800);
    }

    private async playBotMove(): Promise<void> {
        const cell = this.getBotCell();
        this.board[cell] = (this.currentPlayer + 1) as 1 | 2;
        const player = this.players[this.currentPlayer]!;

        if (this.checkWin()) {
            this.cleanup();
            const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;
            await this.interaction.editReply({
                components: [
                    this.buildContainer(`> \`🏆\` ${emoji} **${player.username}** won !`, this.colors.win, true),
                ],
                flags: MessageFlags.IsComponentsV2,
            });
            return;
        }

        if (this.isDraw()) {
            this.cleanup();
            await this.interaction.editReply({
                components: [this.buildContainer("🤝 **Draw !**", this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            });
            return;
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const emoji = this.currentPlayer === 0 ? this.emojis.p1 : this.emojis.p2;

        await this.interaction.editReply({
            components: [this.buildContainer(`${emoji} **${next.username}**'s turn`, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    private getBotCell(): number {
        if (this.difficulty === BotDifficulty.Easy) {
            const empty = Array.from({ length: 9 }, (_, i) => i).filter(i => this.board[i] === 0);
            return empty[Math.floor(Math.random() * empty.length)]!;
        }
        // Perfect minimax — the 3×3 grid is trivial (< 9! nodes)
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

    /** Returns the winning piece (1 or 2) or null. Does not modify winLine. */
    private getWinner(): 1 | 2 | null {
        for (const [a, b, c] of WIN_LINES) {
            if (this.board[a] !== 0 && this.board[a] === this.board[b] && this.board[b] === this.board[c]) {
                return this.board[a] as 1 | 2;
            }
        }
        return null;
    }

    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
    }
}
