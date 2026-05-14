// games/Connect4.ts

import type { Connect4Options } from "../structures/Types";

import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  Interaction,
  User,
  ButtonInteraction,
  MessageFlags,
  Message,
  Colors,
} from "discord.js";

type BoardCell = 0 | 1 | 2;
type Board = BoardCell[][];

const EMOJIS: Record<BoardCell, string> = { 0: "⬛", 1: "🔴", 2: "🟡" };
const WIN_EMOJIS: Record<1 | 2, string> = { 1: "🟠", 2: "⚪" };
const COL_NUMBERS = "1️⃣ 2️⃣ 3️⃣ 4️⃣ 5️⃣ 6️⃣ 7️⃣";
const DIRECTIONS = [[0, 1], [1, 0], [1, 1], [1, -1]] as const;

const ROWS = 6;
const COLS = 7;
const COLLECTOR_TIME = 300_000;
const INVITE_TIME = 30_000;

const COLOR_PLAY = 0x5865f2;
const COLOR_WIN  = 0xffd700;
const COLOR_DRAW = 0x808080;

export default class Connect4 {
  private readonly interaction: Interaction;
  private readonly players: [User, User];

  private board: Board;
  private currentPlayer: 0 | 1;
  private message: Message | null = null;
  private winningCells: Set<string> = new Set();
  private gameOver = false;

  constructor(interaction: Interaction, options: Connect4Options) {
    this.interaction = interaction;
    this.players = [options.player1, options.player2];
    this.currentPlayer = 0;
    this.board = Array.from({ length: ROWS }, () => Array(COLS).fill(0) as BoardCell[]);
  }

  private renderBoard(): string {
    const target = (this.currentPlayer + 1) as 1 | 2;
    const winEmoji = WIN_EMOJIS[target];

    const grid = this.board
      .map((row, r) =>
        row
          .map((cell, c) =>
            this.winningCells.has(`${r},${c}`) ? winEmoji : EMOJIS[cell],
          )
          .join(" "),
      )
      .join("\n");

    return `${COL_NUMBERS}\n${grid}`;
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
    return this.board[0]!.every((cell) => cell !== 0);
  }

  private checkWin(): boolean {
    const target = (this.currentPlayer + 1) as BoardCell;

    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLS; col++) {
        for (const [rd, cd] of DIRECTIONS) {
          const cells: [number, number][] = [];
          let win = true;

          for (let i = 0; i < 4; i++) {
            const r = row + rd * i;
            const c = col + cd * i;
            if (r < 0 || r >= ROWS || c < 0 || c >= COLS || this.board[r]![c] !== target) {
              win = false;
              break;
            }
            cells.push([r, c]);
          }

          if (win) {
            for (const [r, c] of cells) this.winningCells.add(`${r},${c}`);
            return true;
          }
        }
      }
    }
    return false;
  }

  private createButtons(disabled = false): ActionRowBuilder<ButtonBuilder>[] {
    const rows: ActionRowBuilder<ButtonBuilder>[] = [];

    for (let i = 0; i < COLS; i += 5) {
      const row = new ActionRowBuilder<ButtonBuilder>();
      for (let j = i; j < i + 5 && j < COLS; j++) {
        row.addComponents(
          new ButtonBuilder()
            .setCustomId(`c4_${j}`)
            .setLabel(`${j + 1}`)
            .setStyle(ButtonStyle.Secondary)
            .setDisabled(disabled),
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
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`##  Puissance 4`),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `🔴 **${p1!.username}**  vs  🟡 **${p2!.username}**`,
        ),
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(this.renderBoard()),
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(status),
      )
      .addActionRowComponents(...this.createButtons(disabled));
  }

  private buildInviteContainer(status: string, color: number, disabled = false): ContainerBuilder {
    const [challenger, challenged] = this.players;

    return new ContainerBuilder()
      .setAccentColor(color)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## ⚔️ Défi Puissance 4`),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `🔴 **${challenger!.username}** défie 🟡 **${challenged!.username}** !\n\n${status}`,
        ),
      )
      .addSeparatorComponents(
        new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small),
      )
      .addActionRowComponents(
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId("c4_accept")
            .setLabel("✅ Accepter")
            .setStyle(ButtonStyle.Success)
            .setDisabled(disabled),
          new ButtonBuilder()
            .setCustomId("c4_decline")
            .setLabel("❌ Refuser")
            .setStyle(ButtonStyle.Danger)
            .setDisabled(disabled),
        ),
      );
  }

  async start(): Promise<void> {
    if (!this.interaction.isRepliable()) return;

    if (this.players[0].id === this.players[1].id) {
      await this.interaction.reply({
        embeds: [{ description: "Vous ne pouvez pas jouer contre vous même", color: Colors.Red }],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const bot = this.players.find(p => p.bot);
    if (bot) {
      await this.interaction.reply({
        embeds: [{ description: "Vous ne pouvez pas jouer contre un bot", color: Colors.Red }],
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const challenged = this.players[1];

    const response = await this.interaction.reply({
      components: [this.buildInviteContainer(
        `${challenged}, acceptes-tu le défi ?`,
        COLOR_PLAY,
      )],
      flags: MessageFlags.IsComponentsV2,
      withResponse: true,
    });

    const inviteMessage = response.resource!.message!;

    const collector = inviteMessage.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: INVITE_TIME,
      max: 1,
      filter: (btn) => {
        if (btn.user.id !== challenged.id) {
          btn.reply({
            embeds: [{ description: "❌ Ce défi ne te concerne pas.", color: Colors.Red }],
            flags: MessageFlags.Ephemeral,
          });
          return false;
        }
        return true;
      },
    });

    collector.on("collect", async (btn: ButtonInteraction) => {
      if (btn.customId === "c4_decline") {
        await btn.update({
          components: [this.buildInviteContainer(
            `**${challenged.username}** a refusé le défi.`,
            Colors.Red,
            true,
          )],
        });
        return;
      }

      await btn.update({
        components: [this.buildInviteContainer("⏳ Lancement de la partie...", COLOR_PLAY, true)],
      });

      await this.launch(inviteMessage);
    });

    collector.on("end", (collected, reason) => {
      if (reason === "time") {
        inviteMessage.edit({
          components: [this.buildInviteContainer(
            `⏱️ **${challenged.username}** n'a pas répondu au défi.`,
            COLOR_DRAW,
            true,
          )],
        }).catch(() => {});
      }
    });
  }

  private async launch(inviteMessage: Message): Promise<void> {
    await inviteMessage.edit({
      components: [this.buildContainer(`Tour de 🔴 ${this.players[0]}`, COLOR_PLAY)],
    });

    this.message = inviteMessage;

    const collector = this.message.createMessageComponentCollector({
      componentType: ComponentType.Button,
      time: COLLECTOR_TIME,
    });

    collector.on("collect", (btn: ButtonInteraction) => this.handleButton(btn));
    collector.on("end", () => this.handleEnd());
  }

  private async handleButton(button: ButtonInteraction): Promise<void> {
    const player = this.players[this.currentPlayer]!;

    if (button.user.id !== player.id)
      return void button.reply({ embeds:[{description:"❌ Ce n'est pas ton tour.",color:Colors.Red}], flags: MessageFlags.Ephemeral });

    const col = Number(button.customId.split("_")[1]);

    if (!(await this.drop(col)))
      return void button.reply({ embeds:[{description:"❌ Cette colonne est pleine.",color:Colors.Red}] , flags: MessageFlags.Ephemeral });

    if (this.checkWin()){    
      this.gameOver= true;
      return void button.update({
        components: [this.buildContainer(
          `🏆 ${EMOJIS[this.currentPlayer + 1 as 1 | 2]} **${player.username}** a gagné !`,
          COLOR_WIN,
          true,
        )],
      })};

    if (this.isDraw()){
      this.gameOver= true;
      return void button.update({
        components: [this.buildContainer("🤝 **Match nul !**", COLOR_DRAW, true)],
      })};

    this.currentPlayer = this.currentPlayer === 0 ? 1 : 0;
    const next = this.players[this.currentPlayer]!;
    const emoji = EMOJIS[this.currentPlayer + 1 as 1 | 2];

    await button.update({
      components: [this.buildContainer(`Tour de ${emoji} ${next}`, COLOR_PLAY)],
    });
  }

  private async handleEnd(): Promise<void> {
    if (!this.message||this.gameOver) return;
    await this.message.edit({
      components: [this.buildContainer("⏱️ Temps écoulé.", COLOR_DRAW, true)],
    }).catch(() => {});
  }
}