import { Choice, GameNameType, type RPSOptions, type IGame, type GameLocale, type RPSLocale, type GameManagerType } from "@/structures/Types";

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

// Maps each choice to the one it beats.
const BEATS: Record<Choice, Choice> = {
    [Choice.Rock]: Choice.Scissors,
    [Choice.Paper]: Choice.Rock,
    [Choice.Scissors]: Choice.Paper,
};

const CHOICES: Choice[] = [Choice.Rock, Choice.Paper, Choice.Scissors];

export default class RPS implements IGame {
    public readonly gameName = GameNameType.RPS;
    private readonly manager: GameManagerType;
    private interaction: RepliableInteraction;
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: Record<Choice, string>;
    private readonly title: string;
    private readonly loc: RPSLocale;
    private readonly labels: Record<Choice, string>;
    private collector: InteractionCollector<ButtonInteraction> | null = null;
    // Choice per player (index matches players); null until they pick.
    private choices: [Choice | null, Choice | null] = [null, null];
    private readonly turnTimeout: number;
    private readonly cooldownKey: string;

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: RPSOptions, gameLocale: GameLocale) {
        this.manager = manager;
        this.interaction = interaction;
        this.players = options.players;
        this.cooldownKey = `${this.players[0].id}-${this.players[1].id}-${this.gameName}`;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;

        this.loc = gameLocale.rps;
        this.labels = {
            [Choice.Rock]: this.loc.rock,
            [Choice.Paper]: this.loc.paper,
            [Choice.Scissors]: this.loc.scissors,
        };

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
        this.title = lang.title ?? this.loc.title;
    }

    async launch(): Promise<void> {
        this.manager.cooldowns.replace(this.cooldownKey, 300_000);

        const status = this.loc.makeChoice;
        const message = await this.interaction.editReply({
            components: [this.buildContainer(status, this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.collector = message.createMessageComponentCollector({
            componentType: ComponentType.Button,
            time: 300_000,
            idle: this.turnTimeout,
            filter: btn => {
                if (this.players.some(p => p.id === btn.user.id)) return true;
                btn.reply({
                    embeds: [{ description: this.loc.notYourGame, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            },
        });

        this.collector.on("collect", (btn: ButtonInteraction) => this.handleButton(btn));
        this.collector.on("end", async (_, reason) => {
            if (reason === "time" || reason === "idle") return void (await this.handleEnd());
        });
    }

    private async handleButton(components: ButtonInteraction): Promise<void> {
        await components.deferUpdate();
        this.interaction = components;

        const idx = this.players.findIndex(p => p.id === components.user.id) as 0 | 1;

        if (this.choices[idx] !== null) {
            return void (await components.followUp({
                embeds: [{ description: this.loc.alreadyChose, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            }));
        }

        const choice = components.customId.split("_")[1] as Choice;
        this.choices[idx] = choice;

        // Auto-pick for bot opponents before confirming, so a bot game resolves
        // instantly without sending a pointless "waiting for opponent" message.
        const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
        if (this.players[otherIdx].bot && this.choices[otherIdx] === null) {
            this.choices[otherIdx] = CHOICES[Math.floor(Math.random() * CHOICES.length)]!;
        }

        if (this.choices[0] !== null && this.choices[1] !== null) {
            return void (await this.resolve());
        }

        // Opponent is human and hasn't chosen yet — confirm the choice and wait.
        await components.followUp({
            embeds: [
                {
                    description: this.loc.chose(this.emojis[choice], this.labels[choice]),
                    color: this.colors.play,
                },
            ],
            flags: MessageFlags.Ephemeral,
        });

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 300_000);

        return void (await this.interaction.editReply({
            components: [this.buildContainer(this.loc.waiting(this.players[idx].username), this.colors.play)],
            flags: MessageFlags.IsComponentsV2,
        }));
    }

    private async resolve(): Promise<void> {
        const [c1, c2] = this.choices as [Choice, Choice];
        const [p1, p2] = this.players;

        const reveal = `**${p1!.username}** → **${this.emojis[c1]} ${this.labels[c1]}**\n**${p2!.username}** → **${this.emojis[c2]} ${this.labels[c2]}**`;

        let status: string;
        let color: number;

        if (c1 === c2) {
            status = this.loc.tie(reveal);
            color = this.colors.draw;
        } else if (BEATS[c1] === c2) {
            status = this.loc.win(p1!.username, reveal);
            color = this.colors.win;
        } else {
            status = this.loc.win(p2!.username, reveal);
            color = this.colors.win;
        }

        await this.interaction.editReply({
            components: [this.buildContainer(status, color, true)],
            flags: MessageFlags.IsComponentsV2,
        });

        this.cleanup();
    }

    // On timeout: a player who already chose wins by default, otherwise it's a draw.
    private async handleEnd(): Promise<void> {
        const [c1, c2] = this.choices;
        let status: string;
        let color: number;

        if (c1 && !c2) {
            status = this.loc.defaultWin(this.players[0]!.username);
            color = this.colors.win;
        } else if (!c1 && c2) {
            status = this.loc.defaultWin(this.players[1]!.username);
            color = this.colors.win;
        } else {
            status = this.loc.timeout;
            color = this.colors.draw;
        }

        await this.interaction
            .editReply({
                components: [this.buildContainer(status, color, true)],
                flags: MessageFlags.IsComponentsV2,
            })
            .catch(() => {});

        this.cleanup();
    }

    private buildContainer(status: string, color: number, disabled = false): ContainerBuilder {
        const [p1, p2] = this.players;
        const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
            ...CHOICES.map(c => new ButtonBuilder().setCustomId(`rps_${c}`).setLabel(this.labels[c]).setEmoji(this.emojis[c]).setStyle(ButtonStyle.Secondary).setDisabled(disabled))
        );

        return new ContainerBuilder()
            .setAccentColor(color)
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`## ${this.title}`))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(`**${p1.username}**  vs  **${p2.username}**`))
            .addSeparatorComponents(new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small))
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(status))
            .addActionRowComponents(row);
    }

    private cleanup(): void {
        if (this.collector) {
            this.collector.stop("cleanup");
            this.collector = null;
        }
        this.manager.cooldowns.delete(this.cooldownKey);
    }
}
