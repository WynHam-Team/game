// games/PowerFour.ts

import type { Connect4Options } from "../structures/Types";

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
  Interaction,
  Client,
  User,
  ButtonInteraction,
  MessageFlags,
} from "discord.js";

type BoardCell = 0 | 1 | 2;
type Board = BoardCell[][];

const EMOJIS: Record<BoardCell, string> = {
  0: "⚫",
  1: "🔴",
  2: "🟡",
};

const ROWS = 6;
const COLS = 7;
const COLLECTOR_TIME = 300_000;

export default class Connect4 {
  private readonly client: Client;
  private readonly interaction: Interaction;
  private readonly players: [User, User];

  private board: Board;
  private currentPlayer: 0 | 1;
  private message: any;

  constructor(
    client: Client,
    interaction: Interaction,
    options: Connect4Options,
  ) {
    this.client = client;
    this.interaction = interaction;
    this.players = [options.player1, options.player2];
    this.currentPlayer = 0;
    this.board = this.createBoard();
  }

  private createBoard(): Board {
    return Array.from(
      { length: ROWS },
      () => Array(COLS).fill(0) as BoardCell[],
    );
  }

  private renderBoard(): string {
    return this.board
      .map((row) => row.map((cell) => EMOJIS[cell]).join(""))
      .join("\n");
  }

  private async drop(col: number): Promise<boolean> {
    for (let row = ROWS - 1; row >= 0; row--) {
      if (this.board[row]![col] === 0) {
        this.board[row]![col] = (this.currentPlayer + 1) as BoardCell;
        return true;
      }
    }
    return false;
  }

  private isDraw(): boolean {
    return this.board.every((row) => row.every((cell) => cell !== 0));
  }

  private checkWin(): boolean {
    const target = (this.currentPlayer + 1) as BoardCell;
    const directions = [
      [0, 1],
      [1, 0],
      [1, 1],
      [1, -1],
    ];

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        for (const [rowDir, colDir] of directions) {
          if (this.checkDirection(row, col, rowDir!, colDir!, target))
            return true;
        }
      }
    }
    return false;
  }

  private checkDirection(
    row: number,
    col: number,
    rowDir: number,
    colDir: number,
    target: BoardCell,
  ): boolean {
    for (let i = 0; i < 4; i++) {
      const r = row + rowDir * i;
      const c = col + colDir * i;
      if (
        r < 0 ||
        r >= ROWS ||
        c < 0 ||
        c >= COLS ||
        this.board[r]![c] !== target
      )
        return false;
    }
    return true;
  }

  private createButtons(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
    const row = new ActionRowBuilder<ButtonBuilder>();
    for (let i = 0; i < COLS; i++) {
      row.addComponents(
        new ButtonBuilder()
          .setCustomId(`powerfour_${i}`)
          .setLabel(`${i + 1}`)
          .setStyle(ButtonStyle.Secondary)
          .setDisabled(disabled),
      );
    }
    return [row];
  }

  private buildEmbed(description: string): EmbedBuilder {
    return new EmbedBuilder()
      .setTitle("Puissance 4")
      .setDescription(description);
  }

  private getBoardDescription(suffix: string): string {
    return `${this.renderBoard()}\n\n${suffix}`;
  }

  async start(): Promise<void> {
    if (!this.interaction.isRepliable()) return;

    const currentUser = this.players[this.currentPlayer];

    this.message = await this.interaction.reply({
      embeds: [
        this.buildEmbed(this.getBoardDescription(`Tour de ${currentUser}`)),
      ],
      components: this.createButtons(),
      withResponse: true,
    });

    const collector = this.message.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: COLLECTOR_TIME,
    });

    collector.on("collect", (button: ButtonInteraction) =>
      this.handleButton(button),
    );
    collector.on("end", () => this.handleEnd());
  }

  private async handleButton(button: ButtonInteraction): Promise<void> {
    const player = this.players[this.currentPlayer];

    if (button.user.id !== player!.id) {
      return void (await button.reply({
        content: "Ce n'est pas ton tour.",
        flags: MessageFlags.Ephemeral,
      }));
    }

    const col = Number(button.customId.split("_")[1]);

    if (!(await this.drop(col))) {
      return void (await button.reply({
        content: "Cette colonne est pleine.",
        flags: MessageFlags.Ephemeral,
      }));
    }

    if (this.checkWin()) {
      return void (await button.update({
        embeds: [
          this.buildEmbed(this.getBoardDescription(`${player} a gagné !`)),
        ],
        components: this.createButtons(true),
      }));
    }

    if (this.isDraw()) {
      return void (await button.update({
        embeds: [this.buildEmbed(this.getBoardDescription("Match nul."))],
        components: this.createButtons(true),
      }));
    }

    this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;

    await button.update({
      embeds: [
        this.buildEmbed(
          this.getBoardDescription(
            `Tour de ${this.players[this.currentPlayer]}`,
          ),
        ),
      ],
      components: this.createButtons(),
    });
  }

  private async handleEnd(): Promise<void> {
    if (!this.message) return;
    await this.message
      .edit({ components: this.createButtons(true) })
      .catch(() => {});
  }
}
