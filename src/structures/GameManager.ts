import type { Connect4Options, RPSOptions, TicTacToeOptions, HangmanOptions, GameManagerOptions } from "./Types";

import { Client, Colors, Interaction, MessageFlags, User } from "discord.js";
import { GameNameType } from "./Types";
import { Connect4, RPS, TicTacToe, Hangman } from "../games";
import { MenuSelectDifficulty, MenuWaitPlayer } from "./Utils";

import { LRUCache } from "lru-cache";

const PlayersCache = new LRUCache<string, string>({
    max: 1000,
    ttl: 60 * 1000 * 15,
    ttlAutopurge: true,
});

/** Point d'entrée principal de la librairie. Gère la validation et le lancement des jeux. */
export class GameManager {
    /** Client Discord.js associé au manager. */
    readonly client: Client;
    /** Cache des joueurs. */
    readonly options: GameManagerOptions;

    /**
     * @param client Le client Discord.js de votre bot.
     */
    constructor(client: Client, options: GameManagerOptions = {}) {
        this.client = client;
        this.options = {
            antispam: options.antispam ?? true,
        };
    }

    /**
     * Valide les joueurs, affiche l'invitation et lance la partie.
     * @param gameName Le jeu à lancer (voir `GameNameType`).
     * @param interaction L'interaction slash command qui déclenche la partie.
     * @param options Les joueurs et la personnalisation visuelle.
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

        const { player1, player2 } = options as Connect4Options | RPSOptions | TicTacToeOptions;
        // if (!(await this.validatePlayers(interaction, player1, player2))) return;

        switch (gameName) {
            case GameNameType.Connect4: {
                const opts = options as Connect4Options;
                const game = new Connect4(interaction, opts);
                await new MenuWaitPlayer(this.client, interaction, {
                    title: opts.lang?.inviteTitle ?? "Défi Puissance 4",
                }).start(game, player1, player2);
                return;
            }

            case GameNameType.RPS: {
                const opts = options as RPSOptions;
                if (player2.bot) {
                    await new RPS(interaction, opts).launch(null);
                } else {
                    const game = new RPS(interaction, opts);
                    await new MenuWaitPlayer(this.client, interaction, {
                        title: opts.lang?.inviteTitle ?? "Défi Pierre Feuille Ciseaux",
                    }).start(game, player1, player2);
                }
                return;
            }

            case GameNameType.TicTacToe: {
                const opts = options as TicTacToeOptions;
                if (player2.bot) {
                    const diff = await new MenuSelectDifficulty(interaction).waitForAnswer(player1);
                    if (!diff) return;
                    await new TicTacToe(interaction, {
                        ...opts,
                        difficulty: diff.difficulty,
                    }).launch(diff.message);
                } else {
                    const game = new TicTacToe(interaction, opts);
                    await new MenuWaitPlayer(this.client, interaction, {
                        title: opts.theme?.inviteTitle ?? "Défi Morpion",
                    }).start(game, player1, player2);
                }
                return;
            }
            case GameNameType.Hangman: {
                const opts = options as HangmanOptions;
                const game = new Hangman(interaction, opts);
                await game.launch();
                return;
            }

            default:
                throw new Error("Game not found.");
        }
    }

    /** Vérifie que les joueurs sont valides (pas le même utilisateur, pas un bot comme challenger). */
    private async validatePlayers(interaction: Interaction, player1: User, player2: User): Promise<boolean> {
        if (interaction.isRepliable()) {
            if ((player1 instanceof User) && (player2 instanceof User)) {
                await interaction.followUp({
                    embeds: [
                        {
                            description: "> `❌` Les joueurs doivent être des utilisateurs valides.",
                            color: Colors.Red,
                        },
                    ],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            }

            if (player1.id === player2.id) {
                await interaction.followUp({
                    embeds: [
                        {
                            description: "> `❌` Vous ne pouvez pas jouer contre vous même.",
                            color: Colors.Red,
                        },
                    ],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            }

            if (player1.bot || player2.bot) {
                await interaction.followUp({
                    embeds: [
                        {
                            description: "> `❌` Vous ne pouvez pas jouer contre un bot.",
                            color: Colors.Red,
                        },
                    ],
                    flags: MessageFlags.Ephemeral,
                });
                return false;
            }
        }
        return true;
    }
}
