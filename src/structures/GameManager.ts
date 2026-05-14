import type { Connect4Options } from "./Types";

import { Client, Interaction } from "discord.js";
import { GameNameType } from "./Types";
<<<<<<< HEAD
import { Connect4 } from "../games";
=======
import  {  PowerFour }  from "../games"

>>>>>>> 53d03d5790143690d827a71f35f2991a9ee24dd1

export class GameManager {
    client: Client;

    constructor(client: Client) {
        this.client = client;
    };

    createGame(gameName: GameNameType, interaction: Interaction, options: Connect4Options) {
        switch(gameName){
<<<<<<< HEAD
            case GameNameType.Connect4: {
                return new Connect4(this.client, interaction, options);
=======
            case GameNameType.PowerFour: {
                return new PowerFour(this.client,interaction,{
                        player1:interaction.user,
                        player2:interaction.user,// <--- A modifier
                })
                
>>>>>>> 53d03d5790143690d827a71f35f2991a9ee24dd1
            };
            default: {
                throw new Error("Game not found.");
            };
        };
    };
};