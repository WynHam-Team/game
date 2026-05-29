import {
    Connect4Options,
    RPSOptions,
    TicTacToeOptions,
    HangmanOptions,
    GameManagerOptions,
    GameNameType,
} from "@/structures/Types";
import { Client, Colors, Interaction, Locale, MessageFlags, User } from "discord.js";
import { Connect4, RPS, TicTacToe, Hangman } from "@/games";
import { MenuSelectDifficulty, MenuWaitPlayer, gameCheck, getLang } from "@/structures/Utils";
import type { GameLocale } from "@/locales";
import { CooldownsManager } from "./Utils";

export class GameManager {
    readonly client: Client;
    readonly options: GameManagerOptions;
    public readonly cooldowns = CooldownsManager;
    private readonly defaultLocaleKey?: Locale;

    /**
     * @param client Your bot's Discord.js client.
     * @param options Manager configuration options.
     */
    constructor(client: Client, options: GameManagerOptions) {
        this.valideOptions(client, options);

        this.client = client;
        this.options = {
            antiSpam: {
                enable: options.antiSpam.enable,
                time: options.antiSpam.time,
            },
        };

        if (options.locale) this.defaultLocaleKey = options.locale;
    }

    /** Validates the given options */
    private valideOptions(client: Client, options: GameManagerOptions) {
        if (!client) throw new Error("Client is required");
        if (!options) throw new Error("Options is required");

        if (options.antiSpam.enable && options.antiSpam.time <= 0) throw new Error("Time must be greater than 0");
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
    async createGame(
        gameName: GameNameType,
        interaction: Interaction,
        options: Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions
    ): Promise<void> {
        if (!interaction.isRepliable()) throw new Error("Interaction is not repliable.");
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply();

        gameCheck(options);

        const gameLocale = getLang(options.locale ?? this.defaultLocaleKey);

        const { players } = options;
        if (this.options.antiSpam.enable) {
            const cacheKey = `${[players[0].id, players[1].id].sort().join("-")}`;
            const cachedGame = this.cooldowns.see(cacheKey, this.options.antiSpam.time);
            if (cachedGame) {
                return void (await interaction.followUp({
                    embeds: [{ description: gameLocale.manager.alreadyPlaying, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                }));
            }
            this.cooldowns.add(cacheKey, this.options.antiSpam.time);
        }

        switch (gameName) {
            case GameNameType.Connect4: {
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;

                if (this.cooldowns.see(`${players[0].id}-${players[1].id}-${GameNameType.Connect4}`, 45_000)) return;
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
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;

                const opt = options as RPSOptions;
                if (players[1].bot) {
                    await new RPS(this, interaction, opt, gameLocale).launch();
                } else {
                    if (this.cooldowns.see(`${players[0].id}-${players[1].id}-${GameNameType.RPS}`, 45_000)) return;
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
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;

                const opt = options as TicTacToeOptions;
                if (players[1].bot) {
                    if (this.cooldowns.see(`${players[0].id}-${players[1].id}-${GameNameType.TicTacToe}`, 45_000)) return;
                    const diff = await new MenuSelectDifficulty(
                        this,
                        interaction,
                        GameNameType.TicTacToe,
                        players,
                        opt.locale
                    ).waitForAnswer();
                    if (!diff) break;
                    await new TicTacToe(this, interaction, opt, gameLocale).launch();
                } else {
                    if (this.cooldowns.see(`${players[0].id}-${players[1].id}-${GameNameType.TicTacToe}`, 45_000)) return;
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
                if (this.cooldowns.see(`${players[0].id}-${players[1].id}-${GameNameType.Hangman}`, 45_000)) return;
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
    private async validatePlayers(
        interaction: Interaction,
        players: [User, User],
        locale: GameLocale
    ): Promise<boolean> {
        if (!interaction.isRepliable()) return false;

        if (players[0].id === players[1].id) {
            await interaction.followUp({
                embeds: [{ description: locale.manager.selfPlay, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        if (players[1].bot || players[0].bot) {
            await interaction.followUp({
                embeds: [{ description: locale.manager.cantPlayWithBot, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        return true;
    }
}
