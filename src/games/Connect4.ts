import { safeDeferUpdate } from "@/structures/Errors";
import { BaseGame } from "@/structures/BaseGame";
import { GameNameType, InputType, type Connect4Options, type GameManagerType, type Connect4Locale, type GameLocale } from "@/structures/Types";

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
    RepliableInteraction,
    userMention,
} from "discord.js";

const DIRECTIONS = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
] as const;

const ROWS = 6;
const COLS = 7;

export default class Connect4 extends BaseGame {
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: { p1: string; p2: string; empty: string; win: string };
    private readonly title: string;
    private readonly loc: Connect4Locale;
    private readonly inputType: InputType;
    /* 0: empty, 1: Player 1, 2: Player 2. */
    private readonly board = new Int8Array(ROWS * COLS);
    /* Lowest empty row index per column (-1 once the column is full). */
    private readonly heights = new Int8Array(COLS).fill(ROWS - 1);
    private readonly winMask = new Uint8Array(ROWS * COLS);
    private readonly turnTimeout: number;
    private readonly gameTime: number;
    private currentPlayer: 0 | 1;
    private turnTimer: ReturnType<typeof setTimeout> | null = null;
    private consecutiveMisses = 0;
    private readonly buttonStyle: ButtonStyle;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: Connect4Options, gameLocale: GameLocale) {
        super(GameNameType.Connect4, manager, interaction, `${options.players[0].id}-${options.players[1].id}-${GameNameType.Connect4}`, gameLocale);
        this.players = options.players;
        this.currentPlayer = Math.random() < 0.5 ? 0 : 1;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.gameTime = Math.max(300_000, this.turnTimeout + 30_000);

        this.loc = gameLocale.connect4;
        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.inputType = theme.inputType ?? InputType.Buttons;
        this.buttonStyle = theme.buttonStyle ?? ButtonStyle.Primary;
        this.colors = {
            play: theme.colors?.play ?? manager.colors.play,
            win: theme.colors?.win ?? manager.colors.win,
            draw: theme.colors?.draw ?? manager.colors.end,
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
        this.board[row * COLS + col] = this.currentPlayer + 1;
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
                        .setStyle(this.buttonStyle)
                        .setDisabled(disabled || this.heights[j]! < 0)
                );
            }
            rows.push(row);
        }
        return rows;
    }

    private createSelectMenu(disabled = false): ActionRowBuilder<StringSelectMenuBuilder>[] {
        const options: StringSelectMenuOptionBuilder[] = [];
        for (let c = 0; c < COLS; c++) {
            if (disabled || this.heights[c]! >= 0) options.push(new StringSelectMenuOptionBuilder().setLabel(this.loc.column(c + 1)).setValue(`${c}`));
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
        return this.inputType === InputType.SelectMenu ? base.addActionRowComponents(...this.createSelectMenu(disabled)) : base.addActionRowComponents(...this.createButtons(disabled));
    }

    /** Discord timestamp of the current turn's deadline. */
    private deadline(): string {
        return String(Math.floor((Date.now() + this.turnTimeout) / 1000));
    }

    private startTurnTimer(): void {
        if (this.turnTimer) clearTimeout(this.turnTimer);
        /* The game may have ended while the last edit was in flight. */
        if (this.ended) return;
        this.turnTimer = setTimeout(() => void this.serialize(() => this.handleTurnTimeout()).catch(error => this.report(error)), this.turnTimeout);
    }

    private async handleTurnTimeout(): Promise<void> {
        this.consecutiveMisses++;

        if (this.consecutiveMisses >= 2) {
            return void (await this.finish(this.buildContainer(this.loc.cancelledBothMissed, this.colors.draw, true)));
        }

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;

        this.manager.cooldowns.reset(this.cooldownKey, this.gameTime);
        if (this.collector) this.collector.resetTimer();

        const message = await this.render(this.buildContainer(this.loc.turnTimeout(this.cellEmoji(this.currentPlayer + 1), userMention(next.id), this.deadline()), this.colors.play));
        if (!message) return this.cleanup();

        this.startTurnTimer();
    }

    protected async start(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, this.gameTime);

        const firstPlayer = this.players[this.currentPlayer]!;
        const firstStatus = this.loc.turn(this.cellEmoji(this.currentPlayer + 1), userMention(firstPlayer.id), this.deadline());

        const message = await this.render(this.buildContainer(firstStatus, this.colors.play));
        if (!message) return void this.cleanup();

        this.bindCollector(
            message.createMessageComponentCollector({
                componentType: this.inputType === InputType.SelectMenu ? ComponentType.StringSelect : ComponentType.Button,
                time: this.gameTime,
                filter: this.onlyUsers(this.players, this.loc.notYourGame),
            }),
            (i: ButtonInteraction | StringSelectMenuInteraction) => this.playMove(i.isStringSelectMenu() ? Number(i.values[0]) : Number(i.customId.split("_")[1]), i),
            () => this.buildContainer(this.loc.timeout, this.colors.draw, true)
        );

        this.startTurnTimer();
    }

    private async playMove(col: number, component: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
        if (!(await safeDeferUpdate(component, { game: this.gameName }))) return;
        await this.serialize(() => this.applyMove(col, component));
    }

    private async applyMove(col: number, component: ButtonInteraction | StringSelectMenuInteraction): Promise<void> {
        this.interaction = component;

        const player = this.players[this.currentPlayer]!;
        if (component.user.id !== player.id) return void (await this.warn(component, this.loc.notYourTurn));

        const row = this.drop(col);
        if (row === -1) return void (await this.warn(component, this.loc.columnFull));
        this.consecutiveMisses = 0;

        if (this.checkWin(row, col)) {
            return void (await this.finish(this.buildContainer(this.loc.win(this.cellEmoji(this.currentPlayer + 1), player.username), this.colors.win, true)));
        }

        if (this.isDraw()) return void (await this.finish(this.buildContainer(this.loc.draw, this.colors.draw, true)));

        this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
        const next = this.players[this.currentPlayer]!;

        this.manager.cooldowns.reset(this.cooldownKey, this.gameTime);
        this.collector?.resetTimer();

        await this.render(this.buildContainer(this.loc.turn(this.cellEmoji(this.currentPlayer + 1), userMention(next.id), this.deadline()), this.colors.play));

        this.startTurnTimer();
    }

    protected override cleanup(): void {
        if (this.turnTimer) {
            clearTimeout(this.turnTimer);
            this.turnTimer = null;
        }
        super.cleanup();
    }
}
