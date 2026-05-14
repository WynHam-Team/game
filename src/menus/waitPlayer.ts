import { Client, Interaction, MessageFlags } from "discord.js";

export class MenuWaitPlayer {
    private client: Client;
    private interaction: Interaction;
    private data: {
        title:string
    };

    constructor(client: Client, interaction: Interaction, data: {
        title: string
    }){
        this.client = client;
        this.interaction = interaction;
        this.data = data;
    }
}