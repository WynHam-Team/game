import { Client, Interaction } from "discord.js";
import { GameNameType } from "./Types";



export class GameManager {
    client: Client;

    constructor(client: Client) {
        this.client = client;
    };

    createGame(gameName: GameNameType, interaction: Interaction) {
        switch(gameName){
            case GameNameType.PowerFour: {
                
            };

            default: {
                throw new Error("Game not found.");
            };
        };
    };
};