import { safeDeferUpdate } from "@/structures/Errors";
import { BaseGame } from "@/structures/BaseGame";
import { GameNameType, type Direction, type SnakeOptions, type GameLocale, type SnakeLocale, type GameManagerType } from "@/structures/Types";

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

const DELTAS: Record<Direction, { x: number; y: number }> = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
};

const OPPOSITE: Record<Direction, Direction> = {
    up: "down",
    down: "up",
    left: "right",
    right: "left",
};

const isDirection = (value: string): value is Direction => Object.hasOwn(DELTAS, value);

/* Hard cap on the game's length, restarted after every move like the idle timer. */
const GAME_TIME = 600_000;

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export default class Snake extends BaseGame {
    private readonly player: User;
    private readonly colors: { play: number; win: number; lose: number };
    private readonly emojis: { head: string; body: string; food: string; empty: string };
    private readonly title: string;
    private readonly loc: SnakeLocale;
    private readonly width: number;
    private readonly height: number;
    private readonly turnTimeout: number;
    /* How long the game stays open without a move: the first of the two collector timers to fire. */
    private readonly closeDelay: number;

    /*
     * Cells are stored as `y * width + x`.
     * Snake body, head first.
     */
    private readonly snake: number[];
    /* Same cells as `snake`, for O(1) collision lookups. */
    private readonly occupied = new Set<number>();
    private direction: Direction = "right";
    private food = -1;
    private score = 0;
    private over = false;
    private won = false;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: SnakeOptions, gameLocale: GameLocale) {
        super(GameNameType.Snake, manager, interaction, `${options.player.id}-${GameNameType.Snake}`, gameLocale);
        this.player = options.player;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.closeDelay = Math.min(this.turnTimeout, GAME_TIME);

        this.loc = gameLocale.snake;

        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? manager.colors.play,
            win: theme.colors?.win ?? manager.colors.win,
            lose: theme.colors?.lose ?? manager.colors.end,
        };
        this.emojis = {
            head: theme.emojis?.head ?? "🟢",
            body: theme.emojis?.body ?? "🟩",
            food: theme.emojis?.food ?? "🍎",
            empty: theme.emojis?.empty ?? "⬛",
        };

        this.title = options.lang?.title ?? this.loc.title;
        this.width = clamp(options.boardWidth ?? 10, 5, 12);
        this.height = clamp(options.boardHeight ?? 10, 5, 12);

        const start = Math.floor(this.height / 2) * this.width + Math.floor(this.width / 2);
        this.snake = [start];
        this.occupied.add(start);
        this.spawnFood();
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 600_000);

        const message = await this.render(this.buildContainer(this.loc.start, this.colors.play));
        if (!message) return void this.cleanup();

        this.bindCollector(
            message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: GAME_TIME,
                idle: this.turnTimeout,
                filter: this.onlyUsers([this.player], this.loc.notYourGame),
            }),
            (btn: ButtonInteraction) => this.handleButton(btn),
            () => this.buildContainer(this.loc.timeout(this.score), this.colors.lose, true)
        );
    }

    private async handleButton(btn: ButtonInteraction): Promise<void> {
        if (!(await safeDeferUpdate(btn, { game: this.gameName }))) return;
        await this.serialize(() => this.applyAction(btn));
    }

    private async applyAction(btn: ButtonInteraction): Promise<void> {
        this.interaction = btn;

        const action = btn.customId.split("_")[1]!;
        if (action === "stop") return void (await this.finish(this.buildContainer(this.loc.quit(this.score), this.colors.lose, true)));

        if (!isDirection(action)) return;
        /* Ignore a 180° turn into the snake's own neck. */
        if (this.snake.length > 1 && OPPOSITE[this.direction] === action) return;

        this.direction = action;
        this.step();

        if (this.won) return void (await this.finish(this.buildContainer(this.loc.win(this.score), this.colors.win, true)));
        if (this.over) return void (await this.finish(this.buildContainer(this.loc.gameOver(this.score), this.colors.lose, true)));

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 600_000);

        await this.render(this.buildContainer(this.loc.start, this.colors.play));
    }

    /* Advances the snake one cell in the current direction, resolving collisions and food. */
    private step(): void {
        const head = this.snake[0]!;
        const delta = DELTAS[this.direction];
        const nx = (head % this.width) + delta.x;
        const ny = Math.floor(head / this.width) + delta.y;

        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) {
            this.over = true;
            return;
        }

        const next = ny * this.width + nx;
        const ate = next === this.food;
        const tail = this.snake[this.snake.length - 1]!;
        /* When not eating, the tail frees up, so it isn't an obstacle this step. */
        if (this.occupied.has(next) && (ate || next !== tail)) {
            this.over = true;
            return;
        }

        if (!ate) this.occupied.delete(this.snake.pop()!);
        this.snake.unshift(next);
        this.occupied.add(next);

        if (ate) {
            this.score++;
            if (this.snake.length === this.width * this.height) {
                this.won = true;
                return;
            }
            this.spawnFood();
        }
    }

    private spawnFood(): void {
        const empty: number[] = [];
        for (let cell = 0; cell < this.width * this.height; cell++) if (!this.occupied.has(cell)) empty.push(cell);
        if (empty.length === 0) return;
        this.food = empty[Math.floor(Math.random() * empty.length)]!;
    }

    private buildBoard(): string {
        const head = this.snake[0]!;
        const rows: string[] = [];
        for (let y = 0; y < this.height; y++) {
            let row = "";
            for (let x = 0; x < this.width; x++) {
                const cell = y * this.width + x;
                if (cell === head) row += this.emojis.head;
                else if (this.occupied.has(cell)) row += this.emojis.body;
                else if (cell === this.food) row += this.emojis.food;
                else row += this.emojis.empty;
            }
            rows.push(row);
        }
        return rows.join("\n");
    }

    private buildControls(): ActionRowBuilder<ButtonBuilder> {
        return new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId("snake_left").setEmoji("⬅️").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("snake_up").setEmoji("⬆️").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("snake_down").setEmoji("⬇️").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("snake_right").setEmoji("➡️").setStyle(ButtonStyle.Primary),
            new ButtonBuilder().setCustomId("snake_stop").setEmoji("⏹️").setStyle(ButtonStyle.Danger)
        );
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const base = new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## 🐍 ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.buildBoard()))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${this.loc.score(this.score)}\n${status}`));

        if (!disabled) base.addTextDisplayComponents(new TextDisplayBuilder().setContent(this.closingLine(this.closeDelay))).addActionRowComponents(this.buildControls());
        return base;
    }
}
