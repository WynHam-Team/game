import type { Connect4Options, IGame } from "../structures/Types";

import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    ContainerBuilder,
    TextDisplayBuilder,
    SeparatorBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    StringSelectMenuInteraction,
    User,
    ButtonInteraction,
    MessageFlags,
    Message,
    Colors,
    RepliableInteraction,
} from "discord.js";

const DIRECTIONS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
] as const;

const ROWS = 6;
const COLS = 7;
const COLLECTOR_TIME = 300_000;

export default class Connect4 implements IGame {
    private readonly interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: { p1: string; p2: string; empty: string; win: string };
    private readonly title: string;
    private readonly inputType: "buttons" | "select";

    private readonly board = new Int8Array(ROWS * COLS);
    private readonly heights = new Int8Array(COLS).fill(ROWS - 1);
    private readonly winMask = new Uint8Array(ROWS * COLS);
    private readonly turnTimeout: number;

    private currentPlayer: 0 | 1;
    private turnTimer: ReturnType<typeof setTimeout> | null = null;
    private consecutiveMisses = 0;
    private message: Message | null = null;
    private collector: { stop(): void } | null = null;
    private gameOver = false;

    constructor(interaction: RepliableInteraction, options: Connect4Options) {
        this.interaction = interaction;
        this.players = [options.player1, options.player2];
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;

        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.inputType = theme.inputType ?? "buttons";
        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            draw: theme.colors?.draw ?? 0x808080,
        };
        this.emojis = {
            p1: theme.emojis?.player1 ?? "🔴",
            p2: theme.emojis?.player2 ?? "🟡",
            empty: theme.emojis?.empty ?? "⬛",
            win: theme.emojis?.win ?? "⚪",
        };
        this.title = lang.title ?? "Puissance 4";
    }

    private cellEmoji(cell: number): string {
        if (cell === 1) return this.emojis.p1;
        if (cell === 2) return this.emojis.p2;
        return this.emojis.empty;
    }

    private renderBoard(): string {
        let grid = "";
        for (let r = 0; r < ROWS; r++) {
            if (r > 0) grid += "\n";
            for (let c = 0; c < COLS; c++) {
                if (c > 0) grid += " ";
                const idx = r * COLS + c;
                grid += this.winMask[idx] ? this.emojis.win : this.cellEmoji(this.board[idx]!);
            }
        }
        return `1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣\n${grid}`;
    }

    private drop(col: number): number {
        const row = this.heights[col]!;
        if (row < 0) return -1;
        const piece = (this.currentPlayer + 1) as 1 | 2;
        this.board[row * COLS + col] = piece;
        this.heights[col] = row - 1;
        return row;
    }

    private isDraw(): boolean {
        for (let c = 0; c < COLS; c++) if (this.heights[c]! >= 0) return false;
        return true;
    }

    private checkWin(row: number, col: number): boolean {
        const piece = this.board[row * COLS + col]!;
        if (!piece) return false;
        for (const [rd, cd] of DIRECTIONS) {
            const cells: number[] = [row * COLS + col];
            for (let d = 1; d < 4; d++) {
                const r = row + rd * d,
                    c = col + cd * d;
                if (r < 0 || r >= ROWS || c < 0 || c >= COLS || this.board[r * COLS + c] !== piece) break;
                cells.push(r * COLS + c);
            }
            for (let d = 1; d < 4; d++) {
                const r = row - rd * d,
                    c = col - cd * d;
                if (r < 0 || r >= ROWS || c < 0 || c >= COLS || this.board[r * COLS + c] !== piece) break;
                cells.push(r * COLS + c);
            }
            if (cells.length >= 4) {
                for (const idx of cells) this.winMask[idx] = 1;
                return true;
            }
        }
        return false;
    }

    private createButtons(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
        const rows: ActionRowBuilder<ButtonBuilder>[] = [];
        for (let i = 0; i < COLS; i += 5) {
            const row = new ActionRowBuilder<ButtonBuilder>();
            for (let j = i; j < Math.min(i + 5, COLS); j++) {
                row.addComponents(
                    new ButtonBuilder()
                        .setCustomId(`c4_${j}`)
                        .setLabel(`${j + 1}`)
                        .setStyle(ButtonStyle.Secondary)
                        .setDisabled(disabled)
                );
            }
            rows.push(row);
        }
        return rows;
    }

    private createSelectMenu(disabled = false): ActionRowBuilder<StringSelectMenuBuilder>[] {
        const options: StringSelectMenuOptionBuilder[] = [];
        if (disabled) {
            for (let c = 0; c < COLS; c++)
                options.push(new StringSelectMenuOptionBuilder().setLabel(`Colonne ${c + 1}`).setValue(`${c}`));
        } else {
            for (let c = 0; c < COLS; c++)
                if (this.heights[c]! >= 0)
                    options.push(new StringSelectMenuOptionBuilder().setLabel(`Colonne ${c + 1}`).setValue(`${c}`));
        }
        const menu = new StringSelectMenuBuilder()
            .setCustomId("c4_select")
            .setPlaceholder("Choisissez une colonne…")
            .addOptions(options)
            .setDisabled(disabled);
        return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)];
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        const base = new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(
                    `${this.emojis.p1} **${p1!.username}**  vs  ${this.emojis.p2} **${p2!.username}**`
                )
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.renderBoard()))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status));
        if (this.inputType === "select") return base.addActionRowComponents(...this.createSelectMenu(disabled));
        return base.addActionRowComponents(...this.createButtons(disabled));
    }

    private startTurnTimer(): void {
        if (this.turnTimer) clearTimeout(this.turnTimer);
        this.turnTimer = setTimeout(() => this.handleTurnTimeout(), this.turnTimeout);
    }

    private async handleTurnTimeout(): Promise<void> {
        if (this.gameOver) return;
        this.consecutiveMisses++;

        if (this.consecutiveMisses >= 2) {
            this.gameOver = true;
            this.cleanup();
            await this.message!.edit({
                components: [this.buildContainer("⏱️ Aucun joueur n'a joué — partie annulée.", this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            }).catch(() => {});
            return;
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const timeoutSecs = this.turnTimeout / 1000;

        await this.message!.edit({
            components: [
                this.buildContainer(
                    `⏱️ Temps écoulé — Tour de ${this.cellEmoji(this.currentPlayer + 1)} **${next.username}** (${timeoutSecs}s)`,
                    this.colors.play
                ),
            ],
            flags: MessageFlags.IsComponentsV2,
        }).catch(() => {});

        this.startTurnTimer();
    }

    private cleanup(): void {
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
        this.collector?.stop();
        this.collector = null;
    }

    async launch(inviteMessage: Message | null): Promise<void> {
        const firstPlayer = this.players[this.currentPlayer]!;
        const timeoutSecs = this.turnTimeout / 1000;
        const firstStatus = `Tour de ${this.cellEmoji(this.currentPlayer + 1)} **${firstPlayer.username}** (${timeoutSecs}s)`;

        if (inviteMessage) {
            await inviteMessage.edit({
                components: [this.buildContainer(firstStatus, this.colors.play)],
                flags: MessageFlags.IsComponentsV2,
            });
            this.message = inviteMessage;
        } else {
            this.message = await this.interaction.followUp({
                components: [this.buildContainer(firstStatus, this.colors.play)],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true,
            });
        }

        const outsiderReply = (i: ButtonInteraction | StringSelectMenuInteraction) =>
            i.reply({
                embeds: [{ description: "❌ Tu ne participes pas à cette partie.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });

        if (this.inputType === "select") {
            const col = this.message.createMessageComponentCollector({
                componentType: ComponentType.StringSelect,
                time: COLLECTOR_TIME,
                filter: sel => {
                    if (this.players.some(p => p.id === sel.user.id)) return true;
                    outsiderReply(sel);
                    return false;
                },
            });
            col.on("collect", (sel: StringSelectMenuInteraction) => this.playMove(Number(sel.values[0]), sel));
            col.on("end", () => this.handleEnd());
            this.collector = col;
        } else {
            const col = this.message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: COLLECTOR_TIME,
                filter: btn => {
                    if (this.players.some(p => p.id === btn.user.id)) return true;
                    outsiderReply(btn);
                    return false;
                },
            });
            col.on("collect", (btn: ButtonInteraction) => this.playMove(Number(btn.customId.split("_")[1]), btn));
            col.on("end", () => this.handleEnd());
            this.collector = col;
        }

        this.startTurnTimer();
    }

    private async playMove(col: number, interaction: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
        const player = this.players[this.currentPlayer]!;

        if (interaction.user.id !== player.id) {
            return void interaction.reply({
                embeds: [{ description: "❌ Ce n'est pas ton tour.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        const row = this.drop(col);
        if (row === -1) {
            return void interaction.reply({
                embeds: [{ description: "❌ Cette colonne est pleine.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        this.consecutiveMisses = 0;

        if (this.checkWin(row, col)) {
            this.gameOver = true;
            this.cleanup();
            return void interaction.update({
                components: [
                    this.buildContainer(
                        `🏆 ${this.cellEmoji(this.currentPlayer + 1)} **${player.username}** a gagné !`,
                        this.colors.win,
                        true
                    ),
                ],
            });
        }

        if (this.isDraw()) {
            this.gameOver = true;
            this.cleanup();
            return void interaction.update({
                components: [this.buildContainer("🤝 **Match nul !**", this.colors.draw, true)],
            });
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const timeoutSecs = this.turnTimeout / 1000;

        await interaction.update({
            components: [
                this.buildContainer(
                    `Tour de ${this.cellEmoji(this.currentPlayer + 1)} **${next.username}** (${timeoutSecs}s)`,
                    this.colors.play
                ),
            ],
        });

        this.startTurnTimer();
    }

    private async handleEnd(): Promise<void> {
        if (!this.message || this.gameOver) return;
        this.gameOver = true;
        await this.message
            .edit({
                components: [this.buildContainer("⏱️ Temps écoulé.", this.colors.draw, true)],
            })
            .catch(() => {});
        this.cleanup();
    }
}
