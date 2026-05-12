import{ Interaction, Client } from "discord.js";

class PowerFour {
    client: Client;
    interaction: Interaction;

    constructor (client: Client, interaction: Interaction, options) {
        this.client = client;
        this.interaction = interaction;
        this.options = options
    };

};