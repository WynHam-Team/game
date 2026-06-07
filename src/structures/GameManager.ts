import { type Connect4Options, type RPSOptions, type TicTacToeOptions, type HangmanOptions, type SnakeOptions, type GameManagerOptions, type GameLocale, GameNameType } from "@/structures/Types";
import { Client, Colors, Interaction, Locale, MessageFlags, User } from "discord.js";
import { Connect4, RPS, TicTacToe, Hangman, Snake } from "@/games";
import { MenuSelectDifficulty, MenuWaitPlayer, gameCheck, getLang } from "@/structures/Utils";
import { CooldownsManager } from "./Utils";
import { locales } from "@/locales";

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
        if (!client) throw new Error("Client is required");
        const supportedLocales = Object.keys(locales);

        if (options) {
            if (options.locale && !supportedLocales.includes(options.locale)) throw new Error(`Locale "${options.locale}" is not supported. Available: ${supportedLocales.join(", ")}`);
            if (options.antiSpam && !options.antiSpam.enable && (options.antiSpam.time ?? 5_000) <= 0) throw new Error("Time must be greater than 0");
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
    async createGame(gameName: GameNameType, interaction: Interaction, options: Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions | SnakeOptions): Promise<void> {
        if (!interaction.isRepliable()) throw new Error("Interaction is not repliable.");
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply();

        gameCheck(options);
        const gameLocale = getLang(options.locale);

        // Snake is single-player: no invite, no second player.
        if (gameName === GameNameType.Snake) {
            const opt = options as SnakeOptions;

            if (opt.player.bot) {
                return void (await interaction.followUp({
                    embeds: [{ description: gameLocale.manager.cantPlayWithBot, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                }));
            }

            const cooldownKey = `${opt.player.id}-${gameName}`;
            const playing = this.cooldowns.see(cooldownKey);
            if (playing) {
                return void (await interaction.followUp({ embeds: [{ description: gameLocale.manager.alreadyPlaying(playing), color: Colors.Red }] }));
            }

            if (this.options.antiSpam && this.options.antiSpam.enable && this.options.antiSpam.time) {
                const spamKey = `${opt.player.id}-spam`;
                const time = this.cooldowns.see(spamKey);
                if (time) {
                    return void (await interaction.followUp({ embeds: [{ description: gameLocale.manager.wait(time), color: Colors.Red }] }));
                }
                this.cooldowns.add(spamKey, this.options.antiSpam.time);
            }

            await new Snake(this, interaction, opt, gameLocale).launch();
            return;
        }

        const {
            players: [player1, player2],
            players,
        } = options as Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions;

        const time = this.cooldowns.see(`${player1.id}-${player2.id}-${gameName}`);
        if (time) return void (await interaction.followUp({ embeds: [{ description: gameLocale.manager.alreadyPlaying(time), color: Colors.Red }] }));

        if (this.options.antiSpam && this.options.antiSpam.enable && this.options.antiSpam.time) {
            const cacheKey = `${[player1.id, player2.id].sort().join("-")}`;
            const time = this.cooldowns.see(cacheKey);
            if (time) {
                return void (await interaction.followUp({
                    embeds: [{ description: gameLocale.manager.wait(time), color: Colors.Red }],
                }));
            }
            this.cooldowns.add(cacheKey, this.options.antiSpam.time);
        }

        switch (gameName) {
            case GameNameType.Connect4: {
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;
                const opt = options as Connect4Options;
                const menuWait = new MenuWaitPlayer(
                    this,
                    interaction,
                    GameNameType.Connect4,
                    players,
                    {
                        title: gameLocale.connect4.inviteTitle,
                    },
                    opt.locale
                );

                if (!(await menuWait.verify())) return;
                await new Connect4(this, interaction, opt, gameLocale).launch();
                break;
            }

            case GameNameType.RPS: {
                const opt = options as RPSOptions;
                if (player2.bot) {
                    await new RPS(this, interaction, opt, gameLocale).launch();
                } else {
                    const validate = await this.validatePlayers(interaction, players, gameLocale);
                    if (!validate) return;

                    const menuWait = new MenuWaitPlayer(
                        this,
                        interaction,
                        GameNameType.RPS,
                        players,
                        {
                            title: gameLocale.rps.inviteTitle,
                        },
                        opt.locale
                    );

                    if (!(await menuWait.verify())) return;
                    await new RPS(this, interaction, opt, gameLocale).launch();
                }
                break;
            }

            case GameNameType.TicTacToe: {
                const opt = options as TicTacToeOptions;
                if (player2.bot) {
                    const diff = await new MenuSelectDifficulty(this, interaction, GameNameType.TicTacToe, players, opt.locale).waitForAnswer();
                    if (!diff) break;
                    await new TicTacToe(this, interaction, { ...opt, difficulty: diff.difficulty }, gameLocale).launch();
                } else {
                    const validate = await this.validatePlayers(interaction, players, gameLocale);
                    if (!validate) return;

                    const menuWait = new MenuWaitPlayer(
                        this,
                        interaction,
                        GameNameType.TicTacToe,
                        players,
                        {
                            title: gameLocale.tictactoe.inviteTitle,
                        },
                        opt.locale
                    );

                    if (!(await menuWait.verify())) return;
                    await new TicTacToe(this, interaction, opt, gameLocale).launch();
                }
                break;
            }

            case GameNameType.Hangman: {
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;

                const opt = options as HangmanOptions;
                const waitPlayer = new MenuWaitPlayer(
                    this,
                    interaction,
                    GameNameType.Hangman,
                    players,
                    {
                        title: gameLocale.hangman.inviteTitle,
                    },
                    opt.locale
                );

                if (!(await waitPlayer.verify())) return;
                await new Hangman(this, interaction, opt, gameLocale).launch();
                break;
            }

            default:
                break;
        }
    }

    /** Checks that players are valid (not the same user, not a bot as challenger). */
    private async validatePlayers(interaction: Interaction, players: [User, User], locale: GameLocale): Promise<boolean> {
        if (!interaction.isRepliable()) return false;

        const [player1, player2] = players;
        if (player1.id === player2.id) {
            await interaction.followUp({
                embeds: [{ description: locale.manager.selfPlay, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        if (player2.bot || player1.bot) {
            await interaction.followUp({
                embeds: [{ description: locale.manager.cantPlayWithBot, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        return true;
    }
}
