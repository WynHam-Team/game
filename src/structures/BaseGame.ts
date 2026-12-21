import { safeEdit, safeFollowUp, safeNotify, reportError } from "@/structures/Errors";
import type { GameLocale, GameManagerType, GameNameType, TimerLocale } from "@/structures/Types";
import { Colors, ContainerBuilder, InteractionCollector, type Message, MessageComponentInteraction, MessageFlags, RepliableInteraction, User } from "discord.js";

/** Shared plumbing for every game: guarded Discord calls, collector wiring and cleanup. */
export abstract class BaseGame {
    /* Set once in the constructor. */
    public readonly gameName: GameNameType;
    protected readonly manager: GameManagerType;
    protected readonly cooldownKey: string;
    private readonly timerLoc: TimerLocale;
    private readonly source: RepliableInteraction;

    /* Game state, changes while the game runs. */
    protected interaction: RepliableInteraction;
    private ownMessage: Message | null = null;
    private separate = false;
    protected collector: InteractionCollector<any> | null = null;
    /** Set once the game is over, so delayed work (timers, pending modals) can bail out. */
    protected ended = false;
    /** Tail of the move queue, see `serialize()`. */
    private moveQueue: Promise<void> = Promise.resolve();

    protected constructor(gameName: GameNameType, manager: GameManagerType, interaction: RepliableInteraction, cooldownKey: string, gameLocale: GameLocale) {
        this.gameName = gameName;
        this.manager = manager;
        this.cooldownKey = cooldownKey;
        this.timerLoc = gameLocale.timer;
        this.source = interaction;
        this.interaction = interaction;
    }

    protected abstract start(): Promise<void>;

    async launch(separate = false): Promise<void> {
        this.separate = separate;
        try {
            await this.start();
        } catch (error) {
            this.cleanup();
            throw error;
        }
    }

    /**
     * "Game ends in…" line for a game that closes after `delay` ms without a move.
     * Build it right when the collector timer is (re)armed: Discord then counts down by itself, no edit needed.
     */
    protected closingLine(delay: number): string {
        return this.timerLoc.closesIn(String(Math.floor((Date.now() + delay) / 1000)));
    }

    /** Collector filter that lets `users` through and warns everybody else with `message`. */
    protected onlyUsers(users: readonly User[], message: string) {
        return (i: MessageComponentInteraction): boolean => {
            if (users.some(u => u.id === i.user.id)) return true;
            safeNotify(i, {
                embeds: [{ description: message, color: Colors.Red }],
                flags: MessageFlags.Ephemeral,
            });
            return false;
        };
    }

    /** Wires the collector: errors go to the handler, a `time` end closes the game with `onTimeout()`, any other end frees the players. */
    protected bindCollector(collector: InteractionCollector<any>, onCollect: (i: any) => Promise<void>, onTimeout: () => ContainerBuilder): void {
        this.collector = collector;
        collector.on("collect", i => void onCollect(i).catch(error => this.report(error)));
        collector.on("end", (_, reason) => {
            if (reason === "time") void this.finish(onTimeout()).catch(error => this.report(error));
            else if (!this.ended) this.cleanup();
        });
    }

    /**
     * Runs `task` once every earlier task has settled, and skips it once the game is over.
     * Clicks are handled concurrently, so without it two spammed moves race: their edits land
     * out of order (stale board on screen) and a click still in flight can play on after a win.
     * Acknowledge the interaction *before* queueing, so its 3 second window never waits on the queue.
     */
    protected serialize(task: () => Promise<void>): Promise<void> {
        const run = this.moveQueue.then(() => (this.ended ? undefined : task()));
        this.moveQueue = run.catch(() => undefined);
        return run;
    }

    /** Shows `container` on the game message. Resolves to `null` when the message is gone. */
    protected async render(container: ContainerBuilder): Promise<Message | null> {
        if (this.separate && !this.ownMessage) {
            this.ownMessage = await this.followUp(this.interaction, { components: [container], flags: MessageFlags.IsComponentsV2 });
            return this.ownMessage;
        }
        const message = this.ownMessage && this.interaction === this.source ? this.ownMessage : "@original";
        return this.edit({ components: [container], flags: MessageFlags.IsComponentsV2, message });
    }

    /** Ends the game and shows its final state. */
    protected finish(container: ContainerBuilder) {
        this.cleanup();
        return this.render(container);
    }

    /** `editReply` on the game message, guarded by the library error handler. Resolves to `null` when the message is gone. */
    protected edit(options: Parameters<typeof safeEdit>[1]) {
        return safeEdit(this.interaction, options, { game: this.gameName });
    }

    /** `followUp` guarded by the library error handler. */
    protected followUp(interaction: Parameters<typeof safeFollowUp>[0], options: Parameters<typeof safeFollowUp>[1]) {
        return safeFollowUp(interaction, options, { game: this.gameName });
    }

    /** Sends an ephemeral red notice to `interaction`. */
    protected warn(interaction: RepliableInteraction, description: string) {
        return this.followUp(interaction, { embeds: [{ description, color: Colors.Red }], flags: MessageFlags.Ephemeral });
    }

    /** Reports an error raised from a collector or a timer, which nothing can `await`. */
    protected report(error: unknown): void {
        reportError(error, { game: this.gameName });
    }

    protected cleanup(): void {
        this.ended = true;
        if (this.collector) {
            const collector = this.collector;
            this.collector = null;
            collector.stop("cleanup");
        }
        this.manager.cooldowns.delete(this.cooldownKey);
    }
}
