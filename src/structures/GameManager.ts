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
import { MenuSelectDifficulty, MenuWaitPlayer, gameCheck } from "@/structures/Utils";
import { LRUCache } from "lru-cache";
import { enUS, locales } from "@/locales";
import type { GameLocale } from "@/locales";

export class GameManager {
    readonly client: Client;
    readonly options: GameManagerOptions;
    private antiSpamCache?: LRUCache<string, string>;
    private readonly defaultLocaleKey?: Locale;

    /**
     * @param client Your bot's Discord.js client.
     * @param options Manager configuration options.
     */
    constructor(client: Client, options: GameManagerOptions) {
        this.client = client;
        const antiSpam = {
            enable: options.antiSpam.enable,
            cooldown: options.antiSpam.cooldown,
            maxEntriesCache: options.antiSpam.maxEntriesCache,
        };
        this.options = options.locale !== undefined ? { antiSpam, locale: options.locale } : { antiSpam };
        if (options.locale !== undefined) this.defaultLocaleKey = options.locale;
        if (this.options.antiSpam.enable) {
            this.antiSpamCache = new LRUCache<string, string>({
                max: this.options.antiSpam.maxEntriesCache,
                ttl: this.options.antiSpam.cooldown,
                ttlAutopurge: true,
            });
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
    async createGame(
        gameName: GameNameType,
        interaction: Interaction,
        options: Connect4Options | RPSOptions | TicTacToeOptions | HangmanOptions
    ): Promise<void> {
        if (!interaction.isRepliable()) throw new Error("Interaction is not repliable.");
        if (!interaction.deferred && !interaction.replied) await interaction.deferReply();

        // Resolve: game-level locale > manager default > enUS
        const localeKey = options.locale ?? this.defaultLocaleKey;
        const gameLocale: GameLocale = localeKey !== undefined ? (locales[localeKey] ?? enUS) : enUS;

        // Inject resolved locale key into opts so games pick it up
        const injectLocale = <T extends object>(opts: T): T =>
            localeKey !== undefined ? { ...opts, locale: localeKey } : opts;

        const { players } = options;
        if (this.options.antiSpam.enable && this.antiSpamCache) {
            const cacheKey = `${[players[0].id, players[1].id].sort().join("-")}`;
            const cachedGame = this.antiSpamCache.get(cacheKey);
            if (cachedGame) {
                return void (await interaction.followUp({
                    embeds: [{ description: gameLocale.manager.alreadyPlaying, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                }));
            }
            this.antiSpamCache.set(cacheKey, interaction.id);
        }

        gameCheck(options);

        switch (gameName) {
            case GameNameType.Connect4: {
                const validate = await this.validatePlayers(interaction, players, gameLocale);
                if (!validate) return;

                const opts = injectLocale(options as Connect4Options);
                const menuWait = new MenuWaitPlayer(
                    interaction,
                    players,
                    {
                        title: opts.lang?.inviteTitle ?? gameLocale.connect4.inviteTitle,
                    },
                    gameLocale.invite
                );

                if (!(await menuWait.verify())) return;
                await new Connect4(interaction, opts).launch();
                break;
            }

            case GameNameType.RPS: {
                const opts = injectLocale(options as RPSOptions);
                if (players[1].bot) {
                    await new RPS(interaction, opts).launch();
                } else {
                    const menuWait = new MenuWaitPlayer(
                        interaction,
                        players,
                        {
                            title: opts.lang?.inviteTitle ?? gameLocale.rps.inviteTitle,
                        },
                        gameLocale.invite
                    );

                    if (!(await menuWait.verify())) return;
                    await new RPS(interaction, opts).launch();
                }
                break;
            }

            case GameNameType.TicTacToe: {
                const opts = injectLocale(options as TicTacToeOptions);
                if (players[1].bot) {
                    const diff = await new MenuSelectDifficulty(interaction, gameLocale.difficulty).waitForAnswer(
                        players
                    );
                    if (!diff) break;
                    await new TicTacToe(interaction, { ...opts, difficulty: diff.difficulty }).launch();
                } else {
                    const menuWait = new MenuWaitPlayer(
                        interaction,
                        players,
                        {
                            title: opts.lang?.inviteTitle ?? gameLocale.tictactoe.inviteTitle,
                        },
                        gameLocale.invite
                    );

                    if (!(await menuWait.verify())) return;
                    await new TicTacToe(interaction, opts).launch();
                }
                break;
            }

            case GameNameType.Hangman: {
                const opts = injectLocale(options as HangmanOptions);
                const waitPlayer = new MenuWaitPlayer(
                    interaction,
                    players,
                    {
                        title: opts.lang?.inviteTitle ?? gameLocale.hangman.inviteTitle,
                    },
                    gameLocale.invite
                );

                if (!(await waitPlayer.verify())) return;
                await new Hangman(interaction, opts).launch();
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
