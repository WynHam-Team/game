import { Client, Interaction } from "discord.js";
import { GameNameType } from "./Types";
import  {  PowerFour }  from "../games"


export class GameManager {
    client: Client;

    constructor(client: Client) {
        this.client = client;
    };

    createGame(gameName: GameNameType, interaction: Interaction) {
        switch(gameName){
            case GameNameType.PowerFour: {
                return new PowerFour(this.client,interaction,{
                        player1:interaction.user,
                        player2:interaction.user,// <--- A modifier
                })
                
            };
            default: {
                throw new Error("Game not found.");
            };
        };
    };
};