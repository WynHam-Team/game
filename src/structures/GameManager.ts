import type { Connect4Options, RPSOptions, TicTacToeOptions, HangmanOptions, GameManagerOptions } from "./Types";

import { Client, Colors, Interaction, MessageFlags, User } from "discord.js";
import { GameNameType } from "./Types";
import { Connect4, RPS, TicTacToe, Hangman } from "../games";
import { MenuSelectDifficulty, MenuWaitPlayer } from "./Utils";
import { LRUCache } from "lru-cache";

export class GameManager {
    readonly client: Client;
    readonly options: GameManagerOptions;
    private antiSpamCache?: LRUCache<string, string>;

    /**
     * @param client Your bot's Discord.js client.
     * @param options Manager configuration options.
     */
    constructor(client: Client, options: GameManagerOptions) {
        this.client = client;
        this.options = {
            antiSpamSettings: {
                enable: options.antiSpamSettings.enable,
                cooldown: options.antiSpamSettings.cooldown,
                maxEntriesCache: options.antiSpamSettings.maxEntriesCache,
            },
        };
        if (this.options.antiSpamSettings.enable) {
            this.antiSpamCache = new LRUCache<string, string>({
                max: this.options.antiSpamSettings.maxEntriesCache,
                ttl: this.options.antiSpamSettings.cooldown,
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

        const { players } = options;
        if (this.options.antiSpamSettings.enable && this.antiSpamCache) {
            const cacheKey = `${players[0].id}-${players[1].id}`;
            const cachedGame = this.antiSpamCache.get(cacheKey);
            if (cachedGame) {
                await interaction.followUp({
                    embeds: [{ description: `> ❌ You are already playing against this user.`, color: Colors.Red }],
                    flags: MessageFlags.Ephemeral,
                });
                return;
            }
            this.antiSpamCache.set(cacheKey, interaction.id);
        }

        switch (gameName) {
            case GameNameType.Connect4: {
                const opts = options as Connect4Options;
                const game = new Connect4(interaction, opts);
                await new MenuWaitPlayer(this.client, interaction, {
                    title: opts.lang?.inviteTitle ?? "Connect Four Challenge",
                }).start(game, players);
                return;
            }

            case GameNameType.RPS: {
                const opts = options as RPSOptions;
                if (players[1].bot) {
                    await new RPS(interaction, opts).launch(null);
                } else {
                    const game = new RPS(interaction, opts);
                    await new MenuWaitPlayer(this.client, interaction, {
                        title: opts.lang?.inviteTitle ?? "Rock Paper Scissors Challenge",
                    }).start(game, players);
                }
                return;
            }

            case GameNameType.TicTacToe: {
                const opts = options as TicTacToeOptions;
                if (players[1].bot) {
                    const diff = await new MenuSelectDifficulty(interaction).waitForAnswer(players);
                    if (!diff) return;
                    await new TicTacToe(interaction, { ...opts, difficulty: diff.difficulty }).launch(diff.message);
                } else {
                    const game = new TicTacToe(interaction, opts);
                    await new MenuWaitPlayer(this.client, interaction, {
                        title: opts.lang?.inviteTitle ?? "Tic-Tac-Toe Challenge",
                    }).start(game, players);
                }
                return;
            }

            case GameNameType.Hangman: {
                const opts = options as HangmanOptions;
                await new Hangman(interaction, opts).launch();
                return;
            }

            default:
                throw new Error("Game not found.");
        }
    }

    /** Checks that players are valid (not the same user, not a bot as challenger). */
    private async validatePlayers(interaction: Interaction, players: [User, User]): Promise<boolean> {
        if (!interaction.isRepliable()) return false;

        if (players[0].id === players[1].id) {
            await interaction.followUp({
                embeds: [{ description: "> `❌` You cannot play against yourself.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        if (players[0].bot) {
            await interaction.followUp({
                embeds: [{ description: "> `❌` You cannot play as a bot.", color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        }

        return true;
    }
}
