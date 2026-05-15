import type { RPSOptions, IGame, Choice } from "../structures/Types";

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
    Message,
    Colors,
    RepliableInteraction,
    User,
} from "discord.js";

const BEATS: Record<Choice, Choice> = {
    rock: "scissors",
    paper: "rock",
    scissors: "paper",
};

const LABELS: Record<Choice, string> = {
    rock: "Pierre",
    paper: "Feuille",
    scissors: "Ciseaux",
};

const CHOICES: Choice[] = ["rock", "paper", "scissors"];

const COLLECTOR_TIME = 120_000;

export default class RPS implements IGame {
    private readonly interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: Record<Choice, string>;
    private readonly title: string;

    private choices: [Choice | null, Choice | null] = [null, null];
    private message: Message | null = null;
    private gameOver = false;

    constructor(interaction: RepliableInteraction, options: RPSOptions) {
        this.interaction = interaction;
        this.players = [options.player1, options.player2];

        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.colors = {
            play: theme.colors?.play ?? 0x5865f2,
            win: theme.colors?.win ?? 0xffd700,
            draw: theme.colors?.draw ?? 0x808080,
        };
        this.emojis = {
            rock: theme.emojis?.rock ?? "✊",
            paper: theme.emojis?.paper ?? "🤚",
            scissors: theme.emojis?.scissors ?? "✌️",
        };
        this.title = lang.title ?? "Pierre Feuille Ciseaux";
    }

    async launch(inviteMessage: Message | null): Promise<void> {
        const [p1, p2] = this.players;
        const status = `**${p1!.username}** vs **${p2!.username}** — À vos marques !`;

        if (inviteMessage) {
            await inviteMessage.edit({
                components: [this.buildContainer(status, this.colors.play)],
                flags: MessageFlags.IsComponentsV2,
            });
            this.message = inviteMessage;
        } else {
            this.message = await this.interaction.followUp({
                components: [this.buildContainer(status, this.colors.play)],
                flags: MessageFlags.IsComponentsV2,
                fetchReply: true,
            });
        }

        const collector = this.message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: COLLECTOR_TIME,
            filter: btn => {
                if (this.players.some(p => p.id === btn.user.id)) return true;
                btn.reply({
                    embeds: [{ description: "❌ Tu ne participes pas à cette partie.", color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        collector.on("collect", (btn: ButtonInteraction) => this.handleButton(btn));
        collector.on("end", () => this.handleEnd());
    }

    private async handleButton(btn: ButtonInteraction): Promise<void> {
        if (this.gameOver) return void btn.deferUpdate();

        const idx = this.players.findIndex(p => p.id === btn.user.id) as 0 | 1;

        if (this.choices[idx] !== null) {
            return void btn.reply({
                embeds: [{ description: "❌ Tu as déjà fait ton choix !", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
        }

        const choice = btn.customId.replace("rps_", "") as Choice;
        this.choices[idx] = choice;

        await btn.reply({
            embeds: [
                {
                    description: `✅ Tu as choisi **${this.emojis[choice]} ${LABELS[choice]}** — en attente de l'adversaire…`,
                    color: this.colors.play,
                },
            ],
            flags: MessageFlags.Ephemeral,
        });

        const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
        if (this.players[otherIdx]!.bot && this.choices[otherIdx] === null) {
            this.choices[otherIdx] = CHOICES[Math.floor(Math.random() * CHOICES.length)]!;
        }

        if (this.choices[0] !== null && this.choices[1] !== null) {
            await this.resolve();
        } else {
            await this.message!.edit({
                components: [
                    this.buildContainer(
                        `✅ **${this.players[idx]!.username}** a fait son choix — en attente de l'autre joueur…`,
                        this.colors.play
                    ),
                ],
                flags: MessageFlags.IsComponentsV2,
            });
        }
    }

    private async resolve(): Promise<void> {
        this.gameOver = true;
        const [c1, c2] = this.choices as [Choice, Choice];
        const [p1, p2] = this.players;

        const reveal = `**${p1!.username}** → **${this.emojis[c1]} ${LABELS[c1]}**\n**${p2!.username}** → **${this.emojis[c2]} ${LABELS[c2]}**`;

        let status: string;
        let color: number;

        if (c1 === c2) {
            status = `🤝 **Égalité !**\n\n${reveal}`;
            color = this.colors.draw;
        } else if (BEATS[c1] === c2) {
            status = `🏆 **${p1!.username}** gagne !\n\n${reveal}`;
            color = this.colors.win;
        } else {
            status = `🏆 **${p2!.username}** gagne !\n\n${reveal}`;
            color = this.colors.win;
        }

        await this.message!.edit({
            components: [this.buildContainer(status, color, true)],
            flags: MessageFlags.IsComponentsV2,
        });
    }

    private async handleEnd(): Promise<void> {
        if (!this.message || this.gameOver) return;
        this.gameOver = true;

        const [c1, c2] = this.choices;
        let status: string;
        let color: number;

        if (c1 && !c2) {
            status = `⏱️ **${this.players[0]!.username}** gagne par forfait — l'adversaire n'a pas répondu.`;
            color = this.colors.win;
        } else if (!c1 && c2) {
            status = `⏱️ **${this.players[1]!.username}** gagne par forfait — l'adversaire n'a pas répondu.`;
            color = this.colors.win;
        } else {
            status = "⏱️ Temps écoulé — aucun joueur n'a répondu.";
            color = this.colors.draw;
        }

        await this.message
            .edit({
                components: [this.buildContainer(status, color, true)],
                flags: MessageFlags.IsComponentsV2,
            })
            .catch(() => {});
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            ...CHOICES.map(c =>
                new ButtonBuilder()
                    .setCustomId(`rps_${c}`)
                    .setLabel(LABELS[c])
                    .setEmoji(this.emojis[c])
                    .setStyle(ButtonStyle.Secondary)
                    .setDisabled(disabled)
            )
        );

        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(
                new TextDisplayBuilder().setContent(`**${p1!.username}**  vs  **${p2!.username}**`)
            )
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addActionRowComponents(row);
    }
}
