import { safeEdit, safeNotify, safeDeferUpdate, reportError } from "@/structures/Errors";
import { GameNameType, type SnakeOptions, type IGame, type GameLocale, type SnakeLocale, type GameManagerType } from "@/structures/Types";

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

type Cell = { x: number; y: number };
type Direction = "up" | "down" | "left" | "right";

const DELTAS: Record<Direction, Cell> = {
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

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export default class Snake implements IGame {
    public readonly gameName = GameNameType.Snake;
    private readonly manager: GameManagerType;
    private interaction: RepliableInteraction;
    private readonly player: User;
    private readonly colors: { play: number; win: number; lose: number };
    private readonly emojis: { head: string; body: string; food: string; empty: string };
    private readonly title: string;
    private readonly loc: SnakeLocale;
    private readonly width: number;
    private readonly height: number;
    private readonly turnTimeout: number;
    private readonly cooldownKey: string;
    private collector: InteractionCollector<ButtonInteraction> | null = null;

    // Snake body, head first.
    private snake: Cell[] = [];
    private direction: Direction = "right";
    private food: Cell = { x: 0, y: 0 };
    private score = 0;
    private over = false;
    private won = false;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: SnakeOptions, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.player = options.player;
        this.cooldownKey = `${this.player.id}-${this.gameName}`;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;

        this.loc = gameLocale.snake;

        const theme = options.theme ?? {};
        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            lose: theme.colors?.lose ?? 0x808080,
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

        // Start with a single-cell snake in the middle of the board.
        const start: Cell = { x: Math.floor(this.width / 2), y: Math.floor(this.height / 2) };
        this.snake = [start];
        this.spawnFood();
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 600_000);

        const message = await this.edit({
            components: [this.buildContainer(this.loc.start, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        if (!message) return void this.cleanup();

        this.collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 600_000,
            idle: this.turnTimeout,
            filter: btn => {
                if (btn.user.id === this.player.id) return true;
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
                        components: [this.buildContainer(this.loc.timeout(this.score), this.colors.lose, true)],
                        flags: MessageFlags.IsComponentsV2,
                    });
                } catch (error) {
                    this.report(error);
                }
            }
        });
    }

    private async handleButton(btn: ButtonInteraction): Promise<void> {
        // A dead interaction token cannot be acknowledged: skip this move.
        if (!(await safeDeferUpdate(btn, { game: this.gameName }))) return;
        this.interaction = btn;

        const action = btn.customId.split("_")[1]!;

        if (action === "stop") {
            return void (await this.edit({
                components: [this.buildContainer(this.loc.quit(this.score), this.colors.lose, true)],
                flags: MessageFlags.IsComponentsV2,
            }).finally(() => this.cleanup()));
        }

        const direction = action as Direction;
        // Ignore a 180° turn into the snake's own neck.
        if (this.snake.length > 1 && OPPOSITE[this.direction] === direction) return;

        this.direction = direction;
        this.step();

        if (this.won) {
            return void (await this.edit({
                components: [this.buildContainer(this.loc.win(this.score), this.colors.win, true)],
                flags: MessageFlags.IsComponentsV2,
            }).finally(() => this.cleanup()));
        }

        if (this.over) {
            return void (await this.edit({
                components: [this.buildContainer(this.loc.gameOver(this.score), this.colors.lose, true)],
                flags: MessageFlags.IsComponentsV2,
            }).finally(() => this.cleanup()));
        }

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 600_000);

        await this.edit({
            components: [this.buildContainer(this.loc.start, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    // Advances the snake one cell in the current direction, resolving collisions and food.
    private step(): void {
        const head = this.snake[0]!;
        const delta = DELTAS[this.direction];
        const nx = head.x + delta.x;
        const ny = head.y + delta.y;

        // Wall collision.
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) {
            this.over = true;
            return;
        }

        const ate = nx === this.food.x && ny === this.food.y;
        // When not eating, the tail frees up, so it isn't an obstacle this step.
        const body = ate ? this.snake : this.snake.slice(0, -1);
        if (body.some(s => s.x === nx && s.y === ny)) {
            this.over = true;
            return;
        }

        this.snake.unshift({ x: nx, y: ny });

        if (ate) {
            this.score++;
            if (this.snake.length === this.width * this.height) {
                this.won = true;
                return;
            }
            this.spawnFood();
        } else {
            this.snake.pop();
        }
    }

    // Places the food on a random empty cell.
    private spawnFood(): void {
        const empty: Cell[] = [];
        for (let y = 0; y < this.height; y++) {
            for (let x = 0; x < this.width; x++) {
                if (!this.snake.some(s => s.x === x && s.y === y)) empty.push({ x, y });
            }
        }
        if (empty.length === 0) return;
        this.food = empty[Math.floor(Math.random() * empty.length)]!;
    }

    private buildBoard(): string {
        const rows: string[] = [];
        for (let y = 0; y < this.height; y++) {
            let row = "";
            for (let x = 0; x < this.width; x++) {
                const head = this.snake[0]!;
                if (head.x === x && head.y === y) row += this.emojis.head;
                else if (this.snake.some(s => s.x === x && s.y === y)) row += this.emojis.body;
                else if (this.food.x === x && this.food.y === y) row += this.emojis.food;
                else row += this.emojis.empty;
            }
            rows.push(row);
        }
        return rows.join("\n");
    }

    private buildControls(disabled = false): ActionRowBuilder<ButtonBuilder> {
        return new ActionRowBuilder<ButtonBuilder>().addComponents(
            new ButtonBuilder().setCustomId("snake_left").setEmoji("⬅️").setStyle(ButtonStyle.Primary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("snake_up").setEmoji("⬆️").setStyle(ButtonStyle.Primary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("snake_down").setEmoji("⬇️").setStyle(ButtonStyle.Primary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("snake_right").setEmoji("➡️").setStyle(ButtonStyle.Primary).setDisabled(disabled),
            new ButtonBuilder().setCustomId("snake_stop").setEmoji("⏹️").setStyle(ButtonStyle.Danger).setDisabled(disabled)
        );
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const base = new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## 🐍 ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(this.buildBoard()))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`${this.loc.score(this.score)}\n${status}`));

        if (!disabled) base.addActionRowComponents(this.buildControls());
        return base;
    }

    /** `editReply` on the game message, guarded by the library error handler. Resolves to `null` when the message is gone. */
    private edit(options: Parameters<typeof safeEdit>[1]) {
        return safeEdit(this.interaction, options, { game: this.gameName });
    }

    /** Reports an error raised from a collector — nothing can `await` it. */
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
