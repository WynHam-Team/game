import type { Connect4Options } from "./Types";

import { Client, Interaction } from "discord.js";
import { GameNameType } from "./Types";
import Connect4 from "../games/Connect4";

export class GameManager {
    client: Client;

    constructor(client: Client) {
        this.client = client;
    };

    async createGame(gameName: GameNameType, interaction: Interaction, options: Connect4Options) {
        switch(gameName){
            case GameNameType.Connect4: {
                const connect4 = new Connect4(this.client, interaction, options);
                await connect4.start();
                return;
            };
            default: {
                throw new Error("Game not found.");
            };
        };
    };
};