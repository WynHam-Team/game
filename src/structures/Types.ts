import { User } from "discord.js";

export enum GameNameType {
  Connect4 = "Connect4",
}

export interface Connect4Options {
    player1: User;
    player2: User;
};