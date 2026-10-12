import { safeDeferUpdate } from "@/structures/Errors";
import { BaseGame } from "@/structures/BaseGame";
import { Choice, GameNameType, type RPSOptions, type GameLocale, type RPSLocale, type GameManagerType } from "@/structures/Types";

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
    RepliableInteraction,
    User,
} from "discord.js";

/* Maps each choice to the one it defeats. */
const BEATS: Record<Choice, Choice> = {
    [Choice.Rock]: Choice.Scissors,
    [Choice.Paper]: Choice.Rock,
    [Choice.Scissors]: Choice.Paper,
};

const CHOICES: Choice[] = [Choice.Rock, Choice.Paper, Choice.Scissors];

/* Hard cap on the game's length, restarted after every choice like the idle timer. */
const GAME_TIME = 300_000;

export default class RPS extends BaseGame {
    private readonly players: [User, User];
    private readonly colors: { play: number; win: number; draw: number };
    private readonly emojis: Record<Choice, string>;
    private readonly title: string;
    private readonly loc: RPSLocale;
    private readonly labels: Record<Choice, string>;
    private readonly turnTimeout: number;
    /* How long the game stays open without a choice: the first of the two collector timers to fire. */
    private readonly closeDelay: number;
    /* Choice of each player, indexed like `players`. `null` until they pick. */
    private choices: [Choice | null, Choice | null] = [null, null];
    /**
     * Serializes button handling one click at a time. Two players clicking within the same
     * round-trip would otherwise both read `choices` before either has written to it, so the
     * "both chosen" check can miss the other click and the reply flips between the reveal and
     * the "waiting" message depending on which `editReply` lands last.
     */
    private queue: Promise<void> = Promise.resolve();

    constructor(manager: GameManagerType, interaction: RepliableInteraction, options: RPSOptions, gameLocale: GameLocale) {
        super(GameNameType.RPS, manager, interaction, `${options.players[0].id}-${options.players[1].id}-${GameNameType.RPS}`, gameLocale);
        this.players = options.players;
        this.turnTimeout = (options.turnTimeout ?? 30) * 1000;
        this.closeDelay = Math.min(this.turnTimeout, GAME_TIME);

        this.loc = gameLocale.rps;
        this.labels = {
            [Choice.Rock]: this.loc.rock,
            [Choice.Paper]: this.loc.paper,
            [Choice.Scissors]: this.loc.scissors,
        };

        const lang = options.lang ?? {};
        const theme = options.theme ?? {};

        this.colors = {
            play: theme.colors?.play ?? manager.colors.play,
            win: theme.colors?.win ?? manager.colors.win,
            draw: theme.colors?.draw ?? manager.colors.end,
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

        const message = await this.render(this.buildContainer(this.loc.makeChoice, this.colors.play));
        if (!message) return void this.cleanup();

        this.bindCollector(
            message.createMessageComponentCollector({
                componentType: ComponentType.Button,
                time: GAME_TIME,
                idle: this.turnTimeout,
                filter: this.onlyUsers(this.players, this.loc.notYourGame),
            }),
            (btn: ButtonInteraction) => (this.queue = this.queue.then(() => this.handleButton(btn)).catch(error => this.report(error))),
            () => this.buildTimeoutContainer()
        );
    }

    private async handleButton(component: ButtonInteraction): Promise<void> {
        if (!(await safeDeferUpdate(component, { game: this.gameName }))) return;
        this.interaction = component;

        /* The collector filter only lets the two players through. */
        const idx = this.players[0].id === component.user.id ? 0 : 1;
        if (this.choices[idx] !== null) return void (await this.warn(component, this.loc.alreadyChose));

        const choice = CHOICES.find(c => component.customId === `rps_${c}`);
        if (!choice) return;
        this.choices[idx] = choice;

        await this.followUp(component, {
            embeds: [{ description: this.loc.chose(this.emojis[choice], this.labels[choice]), color: this.colors.play }],
            flags: MessageFlags.Ephemeral,
        });

        /* Bot opponents never click, so pick for them. */
        const otherIdx: 0 | 1 = idx === 0 ? 1 : 0;
        if (this.players[otherIdx].bot && this.choices[otherIdx] === null) {
            this.choices[otherIdx] = CHOICES[Math.floor(Math.random() * CHOICES.length)]!;
        }

        const [c1, c2] = this.choices;
        if (c1 !== null && c2 !== null) return void (await this.resolve(c1, c2));

        this.collector?.resetTimer();
        this.manager.cooldowns.reset(this.cooldownKey, 120_000);

        await this.render(this.buildContainer(this.loc.waiting(this.players[idx].username), this.colors.play));
    }

    /** Reveals both choices and closes the game once everyone has picked. */
    private async resolve(c1: Choice, c2: Choice): Promise<void> {
        const [p1, p2] = this.players;

        const reveal = `**${p1.username}** → **${this.emojis[c1]} ${this.labels[c1]}**\n**${p2.username}** → **${this.emojis[c2]} ${this.labels[c2]}**`;

        if (c1 === c2) return void (await this.finish(this.buildContainer(this.loc.tie(reveal), this.colors.draw, true)));
        await this.finish(this.buildContainer(this.loc.win(BEATS[c1] === c2 ? p1.username : p2.username, reveal), this.colors.win, true));
    }

    /** On timeout, the only player who picked wins by default. */
    private buildTimeoutContainer(): ContainerBuilder {
        const [c1, c2] = this.choices;
        if (c1 && !c2) return this.buildContainer(this.loc.defaultWin(this.players[0].username), this.colors.win, true);
        if (!c1 && c2) return this.buildContainer(this.loc.defaultWin(this.players[1].username), this.colors.win, true);
        return this.buildContainer(this.loc.timeout, this.colors.draw, true);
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
            .addTextDisplayComponents(new TextDisplayBuilder().setContent(disabled ? status : `${status}\n${this.closingLine(this.closeDelay)}`))
            .addActionRowComponents(row);
    }
}
