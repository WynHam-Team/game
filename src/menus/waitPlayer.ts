import {
  Client,
  Interaction,
  User,
  ButtonInteraction,
  Message,
  MessageFlags,
  ComponentType,
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Colors,
} from "discord.js";

const INVITE_TIME = 30_000;
const COLOR_PLAY = 0x5865f2;
const COLOR_DRAW = 0x808080;

export type InviteResult = "accepted" | "declined" | "timeout";

export class MenuWaitPlayer {
  private readonly client: Client;
  private readonly interaction: Interaction;
  private readonly data: { title: string };

  constructor(client: Client, interaction: Interaction, data: { title: string }) {
    this.client = client;
    this.interaction = interaction;
    this.data = data;
  }


  async waitForAnswer(
    challenger: User,
    challenged: User,
  ): Promise<{ result: InviteResult; message: Message | null }> {
    if (!this.interaction.isRepliable()) {
      return { result: "declined", message: null };
    }

    const response = await this.interaction.reply({
      components: [this.buildInviteContainer(
        challenger,
        challenged,
        `<@${challenged.id}>, acceptes-tu le défi ?`,
        COLOR_PLAY,
      )],
      flags: MessageFlags.IsComponentsV2,
      withResponse: true,
    });

    const inviteMessage = response.resource!.message!;

    return new Promise((resolve) => {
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
              challenger,
              challenged,
              `**${challenged.username}** a refusé le défi.`,
              Colors.Red,
              true,
            )],
          });
          resolve({ result: "declined", message: inviteMessage });
          return;
        }

        await btn.update({
          components: [this.buildInviteContainer(
            challenger,
            challenged,
            "⏳ Lancement de la partie...",
            COLOR_PLAY,
            true,
          )],
        });
        resolve({ result: "accepted", message: inviteMessage });
      });

      collector.on("end", (_, reason) => {
        if (reason === "time") {
          inviteMessage.edit({
            components: [this.buildInviteContainer(
              challenger,
              challenged,
              `⏱️ **${challenged.username}** n'a pas répondu au défi.`,
              COLOR_DRAW,
              true,
            )],
          }).catch(() => {});
          resolve({ result: "timeout", message: inviteMessage });
        }
      });
    });
  }

  private buildInviteContainer(
    challenger: User,
    challenged: User,
    status: string,
    color: number,
    disabled = false,
  ): ContainerBuilder {
    return new ContainerBuilder()
      .setAccentColor(color)
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(`## ⚔️ ${this.data.title}`),
      )
      .addTextDisplayComponents(
        new TextDisplayBuilder().setContent(
          `🔴 **${challenger.username}** défie 🟡 **${challenged.username}** !\n\n${status}`,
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
}