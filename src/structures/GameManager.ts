import { DiscordAction, GameNameType, WynhamErrorCode, type GameColors, type GameLauncher, type GameLocale, type GameManagerOptions, type GameOptionsMap } from "@/structures/Types";
import { Client, Colors, Interaction, Locale, MessageFlags, RepliableInteraction, User } from "discord.js";
import { Connect4, RPS, TicTacToe, Hangman, Snake } from "@/games";
import { CooldownsManager, MenuSelectDifficulty, MenuWaitPlayer, gameCheck, getLang, isSupportedLocale } from "@/structures/Utils";
import { locales } from "@/locales";
import { safeDiscordCall, safeFollowUp, WynhamGamesError } from "@/structures/Errors";

const DEFAULT_COLORS: GameColors = {
    play: 0x5865f2,
    win: 0xffd700,
    end: 0x808080,
};

export class GameManager {
    public readonly client: Client;
    public readonly options: GameManagerOptions;
    /** Accent colors every game and menu falls back to when its own `theme.colors` leaves one out. */
    public readonly colors: GameColors;
    public readonly cooldowns = CooldownsManager;

    /**
     * @param client Your bot's Discord.js client.
     * @param options Manager configuration options.
     */
    constructor(client: Client, options?: GameManagerOptions) {
        this.valideOptions(client, options);

        this.client = client;
        this.colors = { ...DEFAULT_COLORS, ...options?.colors };
        this.options = {
            antiSpam: {
                enable: options?.antiSpam?.enable ?? true,
                time: options?.antiSpam?.time ?? 5_000,
            },
            locale: options?.locale ?? Locale.EnglishUS,
            colors: this.colors,
        };
    }

    private valideOptions(client: Client, options?: GameManagerOptions) {
        if (!client) throw new WynhamGamesError(WynhamErrorCode.ClientMissing);
        if (!options) return;

        if (options.locale && !isSupportedLocale(options.locale)) {
            const supportedLocales = Object.keys(locales);
            throw new WynhamGamesError(WynhamErrorCode.LocaleNotSupported, { detail: `(received: "${options.locale}", available: ${supportedLocales.join(", ")})` });
        }
        /* The time only matters while the anti-spam is on. */
        if ((options.antiSpam?.enable ?? true) && (options.antiSpam?.time ?? 5_000) <= 0) {
            throw new WynhamGamesError(WynhamErrorCode.InvalidAntiSpamTime, { detail: `(received: ${options.antiSpam?.time})` });
        }
        for (const [name, color] of Object.entries(options.colors ?? {})) {
            if (!Number.isInteger(color) || color < 0 || color > 0xffffff) {
                throw new WynhamGamesError(WynhamErrorCode.InvalidColor, { detail: `(received: colors.${name} = ${color})` });
            }
        }
    }

    /**
     * Validates the players, shows the invite and launches the game.
     * @param gameName The game to launch (see `GameNameType`).
     * @param interaction The slash command interaction that triggers the game.
     * @param options Players and visual customization. Their type follows `gameName`.
     */
    async createGame<G extends GameNameType>(gameName: G, interaction: Interaction, options: GameOptionsMap[G]): Promise<void> {
        if (!interaction.isRepliable()) throw new WynhamGamesError(WynhamErrorCode.InteractionNotRepliable);
        /* Validated before deferring, so a bad option never leaves a "thinking…" reply behind. */
        gameCheck(options);

        if (!interaction.deferred && !interaction.replied) {
            /* A dead interaction (expired 3s window, already acknowledged elsewhere) resolves to null: nothing can be sent anymore. */
            const deferred = await safeDiscordCall(() => interaction.deferReply(), { action: DiscordAction.Reply, game: gameName });
            if (!deferred) return;
        }

        const gameLocale = getLang(options.locale ?? this.options.locale);
        const launch: GameLauncher<G> = this.launchers[gameName];
        await launch(interaction, options, gameLocale);
    }

    /* One launcher per game, so each one gets its own options type without casting. */
    private readonly launchers: { [G in GameNameType]: GameLauncher<G> } = {
        /* Snake is single-player: no invite, no second player. */
        [GameNameType.Snake]: async (interaction, options, gameLocale) => {
            const { player } = options;
            if (player.bot) return void (await this.deny(interaction, gameLocale.manager.cantPlayWithBot, true));
            if (!(await this.checkCooldowns(interaction, gameLocale, `${player.id}-${GameNameType.Snake}`, `${player.id}-spam`))) return;

            await new Snake(this, interaction, options, gameLocale).launch(interaction.replied);
        },

        [GameNameType.Connect4]: async (interaction, options, gameLocale) => {
            if (!(await this.checkDuelCooldowns(interaction, GameNameType.Connect4, options.players, gameLocale))) return;
            const accepted = await this.invitePlayers(interaction, GameNameType.Connect4, options.players, gameLocale, options.lang?.inviteTitle ?? gameLocale.connect4.inviteTitle);
            if (!accepted) return;
            await new Connect4(this, accepted, options, gameLocale).launch();
        },

        [GameNameType.RPS]: async (interaction, options, gameLocale) => {
            if (!(await this.checkDuelCooldowns(interaction, GameNameType.RPS, options.players, gameLocale))) return;
            /* A bot opponent cannot answer an invite: it plays straight away. */
            if (options.players[1].bot) return new RPS(this, interaction, options, gameLocale).launch(interaction.replied);

            const accepted = await this.invitePlayers(interaction, GameNameType.RPS, options.players, gameLocale, options.lang?.inviteTitle ?? gameLocale.rps.inviteTitle);
            if (!accepted) return;
            await new RPS(this, accepted, options, gameLocale).launch();
        },

        [GameNameType.TicTacToe]: async (interaction, options, gameLocale) => {
            if (!(await this.checkDuelCooldowns(interaction, GameNameType.TicTacToe, options.players, gameLocale))) return;

            if (options.players[1].bot) {
                /* A difficulty set by the developer skips the menu. */
                if (options.difficulty) return new TicTacToe(this, interaction, options, gameLocale).launch(interaction.replied);

                const choice = await new MenuSelectDifficulty(this, interaction, GameNameType.TicTacToe, options.players, gameLocale.difficulty).ask();
                if (!choice) return;
                await new TicTacToe(this, choice.interaction, { ...options, difficulty: choice.difficulty }, gameLocale).launch();
                return;
            }

            const accepted = await this.invitePlayers(interaction, GameNameType.TicTacToe, options.players, gameLocale, options.lang?.inviteTitle ?? gameLocale.tictactoe.inviteTitle);
            if (!accepted) return;
            await new TicTacToe(this, accepted, options, gameLocale).launch();
        },

        [GameNameType.Hangman]: async (interaction, options, gameLocale) => {
            if (!(await this.checkDuelCooldowns(interaction, GameNameType.Hangman, options.players, gameLocale))) return;
            const accepted = await this.invitePlayers(interaction, GameNameType.Hangman, options.players, gameLocale, options.lang?.inviteTitle ?? gameLocale.hangman.inviteTitle);
            if (!accepted) return;
            await new Hangman(this, accepted, options, gameLocale).launch();
        },
    };

    /** `checkCooldowns` for a two-player game: the anti-spam is shared by the pair, whatever the order. */
    private checkDuelCooldowns(interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], gameLocale: GameLocale): Promise<boolean> {
        const [player1, player2] = players;
        const pairKey = [player1.id, player2.id].sort().join("-");
        return this.checkCooldowns(interaction, gameLocale, `${player1.id}-${player2.id}-${gameName}`, pairKey);
    }

    /**
     * Refuses the game if it is already running (`playingKey`) or was started too recently (`spamKey`),
     * then arms the anti-spam cooldown. Resolves to whether the game may start.
     */
    private async checkCooldowns(interaction: RepliableInteraction, gameLocale: GameLocale, playingKey: string, spamKey: string): Promise<boolean> {
        const playing = this.cooldowns.see(playingKey);
        if (playing) {
            await this.deny(interaction, gameLocale.manager.alreadyPlaying(playing));
            return false;
        }

        const antiSpam = this.options.antiSpam;
        if (antiSpam?.enable && antiSpam.time) {
            const wait = this.cooldowns.see(spamKey);
            if (wait) {
                await this.deny(interaction, gameLocale.manager.wait(wait));
                return false;
            }
            this.cooldowns.add(spamKey, antiSpam.time);
        }
        return true;
    }

    private deny(interaction: RepliableInteraction, description: string, ephemeral = false) {
        return safeFollowUp(interaction, {
            embeds: [{ description, color: Colors.Red }],
            ...(ephemeral ? { flags: MessageFlags.Ephemeral } : {}),
        });
    }

    /** Checks the players then waits for the challenged one to accept the invite. Resolves to the interaction the game must edit, or `null`. */
    private async invitePlayers(interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], gameLocale: GameLocale, title: string): Promise<RepliableInteraction | null> {
        if (!(await this.validatePlayers(interaction, players, gameLocale))) return null;
        return new MenuWaitPlayer(this, interaction, gameName, players, title, gameLocale.invite).ask();
    }

    /** Refuses a game against yourself or against a bot. */
    private async validatePlayers(interaction: RepliableInteraction, players: [User, User], locale: GameLocale): Promise<boolean> {
        const [player1, player2] = players;
        const refusal = player1.id === player2.id ? locale.manager.selfPlay : player1.bot || player2.bot ? locale.manager.cantPlayWithBot : null;
        if (!refusal) return true;

        await this.deny(interaction, refusal, true);
        return false;
    }
}
