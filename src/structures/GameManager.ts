import {
    DiscordAction,
    GameNameType,
    WynhamErrorCode,
    type Connect4Options,
    type GameLocale,
    type GameManagerOptions,
    type GameOptionsType,
    type HangmanOptions,
    type RPSOptions,
    type SnakeOptions,
    type TicTacToeOptions,
} from "@/structures/Types";
import { Client, Colors, Interaction, Locale, MessageFlags, RepliableInteraction, User } from "discord.js";
import { Connect4, RPS, TicTacToe, Hangman, Snake } from "@/games";
import { CooldownsManager, MenuSelectDifficulty, MenuWaitPlayer, gameCheck, getLang } from "@/structures/Utils";
import { locales } from "@/locales";
import { safeDiscordCall, safeFollowUp, WynhamGamesError } from "@/structures/Errors";

export class GameManager {
    /** The bot's client instance. */
    public readonly client: Client;
    /** The manager's configuration options. */
    public readonly options: GameManagerOptions;
    /** Cooldowns manager */
    public readonly cooldowns = CooldownsManager;

    /**
     * @param client Your bot's Discord.js client.
     * @param options Manager configuration options.
     */
    constructor(client: Client, options?: GameManagerOptions) {
        this.valideOptions(client, options);

        this.client = client;
        this.options = {
            antiSpam: {
                enable: options?.antiSpam?.enable ?? true,
                time: options?.antiSpam?.time ?? 5_000,
            },
            locale: options?.locale ?? Locale.EnglishUS,
        };
    }

    /** Validates the given options */
    private valideOptions(client: Client, options?: GameManagerOptions) {
        if (!client) throw new WynhamGamesError(WynhamErrorCode.ClientMissing);
        const supportedLocales = Object.keys(locales);

        if (options) {
            if (options.locale && !supportedLocales.includes(options.locale)) {
                throw new WynhamGamesError(WynhamErrorCode.LocaleNotSupported, { detail: `(received: "${options.locale}", available: ${supportedLocales.join(", ")})` });
            }
            if (options.antiSpam && !options.antiSpam.enable && (options.antiSpam.time ?? 5_000) <= 0) {
                throw new WynhamGamesError(WynhamErrorCode.InvalidAntiSpamTime, { detail: `(received: ${options.antiSpam.time})` });
            }
        }
    }

    /**
     * Validates the players, shows the invite and launches the game.
     * @param gameName The game to launch (see `GameNameType`).
     * @param interaction The slash command interaction that triggers the game.
     * @param options Players and visual customization.
     */
    createGame(gameName: GameNameType.Connect4, interaction: Interaction, options: Connect4Options): Promise<void>;
    createGame(gameName: GameNameType.RPS, interaction: Interaction, options: RPSOptions): Promise<void>;
    createGame(gameName: GameNameType.TicTacToe, interaction: Interaction, options: TicTacToeOptions): Promise<void>;
    createGame(gameName: GameNameType.Hangman, interaction: Interaction, options: HangmanOptions): Promise<void>;
    createGame(gameName: GameNameType.Snake, interaction: Interaction, options: SnakeOptions): Promise<void>;
    async createGame(gameName: GameNameType, interaction: Interaction, options: GameOptionsType): Promise<void> {
        if (!interaction.isRepliable()) throw new WynhamGamesError(WynhamErrorCode.InteractionNotRepliable);
        if (!interaction.deferred && !interaction.replied) {
            // A dead interaction (expired 3s window, already acknowledged elsewhere) resolves to null: nothing can be sent anymore.
            const deferred = await safeDiscordCall(() => interaction.deferReply(), { action: DiscordAction.Reply, game: gameName });
            if (!deferred) return;
        }

        gameCheck(options);
        const gameLocale = getLang(options.locale);

        // Snake is single-player: no invite, no second player.
        if (gameName === GameNameType.Snake) {
            const opt = options as SnakeOptions;

            if (opt.player.bot) {
                return void (await safeFollowUp(interaction, {
                    embeds: [{ description: gameLocale.manager.cantPlayWithBot, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                }));
            }

            const cooldownKey = `${opt.player.id}-${gameName}`;
            const playing = this.cooldowns.see(cooldownKey);
            if (playing) {
                return void (await safeFollowUp(interaction, { embeds: [{ description: gameLocale.manager.alreadyPlaying(playing), color: Colors.Red }] }));
            }

            if (this.options.antiSpam && this.options.antiSpam.enable && this.options.antiSpam.time) {
                const spamKey = `${opt.player.id}-spam`;
                const time = this.cooldowns.see(spamKey);
                if (time) {
                    return void (await safeFollowUp(interaction, { embeds: [{ description: gameLocale.manager.wait(time), color: Colors.Red }] }));
                }
                this.cooldowns.add(spamKey, this.options.antiSpam.time);
            }

            await new Snake(this, interaction, opt, gameLocale).launch();
            return;
        }

        const { players } = options as Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions;
        const [player1, player2] = players;

        const time = this.cooldowns.see(`${player1.id}-${player2.id}-${gameName}`);
        if (time) return void (await safeFollowUp(interaction, { embeds: [{ description: gameLocale.manager.alreadyPlaying(time), color: Colors.Red }] }));

        if (this.options.antiSpam && this.options.antiSpam.enable && this.options.antiSpam.time) {
            const cacheKey = [player1.id, player2.id].sort().join("-");
            const spamTime = this.cooldowns.see(cacheKey);
            if (spamTime) return void (await safeFollowUp(interaction, { embeds: [{ description: gameLocale.manager.wait(spamTime), color: Colors.Red }] }));
            this.cooldowns.add(cacheKey, this.options.antiSpam.time);
        }

        switch (gameName) {
            case GameNameType.Connect4: {
                const opt = options as Connect4Options;
                if (!(await this.invitePlayers(interaction, gameName, players, gameLocale, gameLocale.connect4.inviteTitle, opt.locale))) return;
                await new Connect4(this, interaction, opt, gameLocale).launch();
                break;
            }

            case GameNameType.RPS: {
                const opt = options as RPSOptions;
                if (!player2.bot && !(await this.invitePlayers(interaction, gameName, players, gameLocale, gameLocale.rps.inviteTitle, opt.locale))) return;
                await new RPS(this, interaction, opt, gameLocale).launch();
                break;
            }

            case GameNameType.TicTacToe: {
                const opt = options as TicTacToeOptions;
                if (player2.bot) {
                    const diff = await new MenuSelectDifficulty(this, interaction, gameName, players, opt.locale).waitForAnswer();
                    if (!diff) break;
                    await new TicTacToe(this, interaction, { ...opt, difficulty: diff.difficulty }, gameLocale).launch();
                    break;
                }

                if (!(await this.invitePlayers(interaction, gameName, players, gameLocale, gameLocale.tictactoe.inviteTitle, opt.locale))) return;
                await new TicTacToe(this, interaction, opt, gameLocale).launch();
                break;
            }

            case GameNameType.Hangman: {
                const opt = options as HangmanOptions;
                if (!(await this.invitePlayers(interaction, gameName, players, gameLocale, gameLocale.hangman.inviteTitle, opt.locale))) return;
                await new Hangman(this, interaction, opt, gameLocale).launch();
                break;
            }
        }
    }

    /** Validates the players then waits for the challenged player to accept the invite. */
    private async invitePlayers(interaction: RepliableInteraction, gameName: GameNameType, players: [User, User], gameLocale: GameLocale, title: string, locale?: Locale): Promise<boolean> {
        if (!(await this.validatePlayers(interaction, players, gameLocale))) return false;
        return new MenuWaitPlayer(this, interaction, gameName, players, { title }, locale).verify();
    }

    /** Checks that players are valid (not the same user, not a bot as challenger). */
    private async validatePlayers(interaction: RepliableInteraction, players: [User, User], locale: GameLocale): Promise<boolean> {
        const [player1, player2] = players;
        if (player1.id === player2.id) {
            await safeFollowUp(interaction, {
                embeds: [{ description: locale.manager.selfPlay, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        if (player2.bot || player1.bot) {
            await safeFollowUp(interaction, {
                embeds: [{ description: locale.manager.cantPlayWithBot, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        return true;
    }
}
