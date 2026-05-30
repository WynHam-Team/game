import { GameNameType, InputType, type Connect4Options, type IGame, type GameManagerType, type Connect4Locale, type GameLocale } from "@/structures/Types";

import {
    ActionRowBuilder,
    ButtonBuilder,
    ButtonStyle,
    ComponentType,
    ContainerBuilder,
    SeparatorSpacingSize,
    StringSelectMenuBuilder,
    StringSelectMenuOptionBuilder,
    StringSelectMenuInteraction,
    User,
    ButtonInteraction,
    MessageFlags,
    Colors,
    RepliableInteraction,
    InteractionCollector,
} from "discord.js";

const DIRECTIONS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
] as const;

const ROWS = 6;
const COLS = 7;

export default class Connect4 implements IGame {
    /** The name of the game */
    public readonly gameName = GameNameType.Connect4;
    /** Manager of the game */
    private readonly manager: GameManagerType;
    /** The original interaction used to edit the game reply. */
    private interaction: RepliableInteraction;
    /** The two players participating in the game */
    private readonly players: [User, User];
    /** Colors for each game state */
    private readonly colors: { play: number; win: number; draw: number };
    /** Emojis for each player and cell */
    private readonly emojis: { p1: string; p2: string; empty: string; win: string };
    /** Title displayed at the top of the game */
    private readonly title: string;
    /** Active locale strings for this game instance. */
    private readonly loc: Connect4Locale;
    /** Method of input */
    private readonly inputType: InputType;
    /** The game board */
    private readonly board = new Int8Array(ROWS * COLS);
    /** The height of each column */
    private readonly heights = new Int8Array(COLS).fill(ROWS - 1);
    /** The win mask */
    private readonly winMask = new Uint8Array(ROWS * COLS);
    /** Timeout for each turn */
    private readonly turnTimeout: number;
    /** Current player */
    private currentPlayer: 0 | 1;
    /** Timer for each turn */
    private turnTimer: ReturnType<typeof setTimeout> | null = null;
    /** Consecutive misses for the current player */
    private consecutiveMisses = 0;
    /** Collector for the game */
    private collector: InteractionCollector<any> | null = null;

    /**
     * Creates a new Connect4 game instance.
     *
     * @param manager - Manager of the game.
     * @param interaction - The repliable interaction that initiated the game.
     * @param options - Configuration options (players, lang, theme).
     * @param gameLocale - Locale strings for this game instance.
     */
    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: Connect4Options, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;

        this.loc = gameLocale.connect4;
        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.inputType = theme.inputType ?? InputType.Buttons;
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
        this.title = lang.title ?? this.loc.title;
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
            for (let c = 0; c < COLS; c++) options.push(new StringSelectMenuOptionBuilder().setLabel(this.loc.column(c + 1)).setValue(`${c}`));
        } else {
            for (let c = 0; c < COLS; c++) if (this.heights[c]! >= 0) options.push(new StringSelectMenuOptionBuilder().setLabel(this.loc.column(c + 1)).setValue(`${c}`));
        }
        const menu = new StringSelectMenuBuilder().setCustomId("c4_select").setPlaceholder(this.loc.choosePlaceholder).addOptions(options).setDisabled(disabled);
        return [new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu)];
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        const base = new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(text => text.setContent(`## ${this.title}`))
            .addTextDisplayComponents(text => text.setContent(`${this.emojis.p1} **${p1.username}**  vs  ${this.emojis.p2} **${p2.username}**`))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(this.renderBoard()))
            .addSeparatorComponents(sep => sep.setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(text => text.setContent(status));
        return this.inputType === "select" ? base.addActionRowComponents(...this.createSelectMenu(disabled)) : base.addActionRowComponents(...this.createButtons(disabled));
    }

    private startTurnTimer(): void {
        if (this.turnTimer) clearTimeout(this.turnTimer);
        this.turnTimer = setTimeout(() => this.handleTurnTimeout(), this.turnTimeout);
    }

    private async handleTurnTimeout(): Promise<void> {
        this.consecutiveMisses++;

        if (this.consecutiveMisses >= 2) {
            this.cleanup();
            await this.interaction.editReply({
                components: [this.buildContainer(this.loc.cancelledBothMissed, this.colors.draw, true)],
                flags: MessageFlags.IsComponentsV2,
            });
            return;
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const timestamp = String(Math.floor((Date.now() + this.turnTimeout) / 1000));

        await this.interaction.editReply({
            components: [this.buildContainer(this.loc.turnTimeout(this.cellEmoji(this.currentPlayer + 1), next.username, timestamp), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.startTurnTimer();
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);

        const firstPlayer = this.players[this.currentPlayer]!;
        const firstTimestamp = String(Math.floor((Date.now() + this.turnTimeout) / 1000));
        const firstStatus = this.loc.firstTurn(this.cellEmoji(this.currentPlayer + 1), firstPlayer.username, firstTimestamp);

        const message = await this.interaction.editReply({
            components: [this.buildContainer(firstStatus, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            componentType: this.inputType === "select" ? ComponentType.StringSelect : ComponentType.Button,
            time: 300_000,
            filter: async i => {
                if (this.players.some(p => p.id === i.user.id)) return true;
                i.reply({
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", async interactionButton => {
            const col = this.inputType === "select" ? Number(interactionButton.values[0]) : Number(interactionButton.customId.split("_")[1]);
            await this.playMove(col, interactionButton);
        });

        this.collector.on("end", async (_, reason) => {
            if (reason === "time") {
                await this.interaction.editReply({
                    components: [this.buildContainer(this.loc.timeout, this.colors.draw, true)],
                    flags: MessageFlags.IsComponentsV2,
                });
            }
        });

        this.startTurnTimer();
    }

    private async playMove(col: number, component: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
        await component.deferUpdate();
        this.interaction = component;

        const player = this.players[this.currentPlayer]!;
        if (component.user.id !== player.id) {
            return void (await this.interaction.followUp({
                embeds: [{ description: this.loc.notYourTurn, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        const row = this.drop(col);
        if (row === -1) {
            return void (await this.interaction.followUp({
                embeds: [{ description: this.loc.columnFull, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }
        if (this.consecutiveMisses) this.consecutiveMisses = 0;

        if (this.checkWin(row, col)) {
            this.cleanup();
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.win(this.cellEmoji(this.currentPlayer + 1), player.username), this.colors.win, true)],
            }));
        }

        if (this.isDraw()) {
            this.cleanup();
            return void (await this.interaction.editReply({
                components: [this.buildContainer(this.loc.draw, this.colors.draw, true)],
            }));
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;
        const timestamp = String(Math.floor((Date.now() + this.turnTimeout) / 1000));

        this.manager.cooldowns.reset(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`, 300_000);
        this.collector?.resetTimer();

        await this.interaction.editReply({
            components: [this.buildContainer(this.loc.turn(this.cellEmoji(this.currentPlayer + 1), next.username, timestamp), this.colors.play)],
        });

        this.startTurnTimer();
    }

    private cleanup(): void {
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }

        this.manager.cooldowns.delete(`${this.players[0].id}-${this.players[1].id}-${this.gameName}`);
    }
}
