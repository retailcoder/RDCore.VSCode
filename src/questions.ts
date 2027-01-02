// The questions the language server asks the user (window/showMessageRequest). No VS Code API here, so the tests run the very same code.

/** Shows a question, as a dialog or as a notification, and gives the action chosen. */
export type AskUser<T> = (modal: boolean) => PromiseLike<T | undefined>;

/**
 * How the server's questions are shown. VS Code hides a notification after some seconds, unanswered: while something here waits for what the question
 * decides, it is a dialog instead.
 */
export class Questions {
    private waiting = 0;

    /** Runs a request whose answer may wait for the user's. */
    async during<T>(request: () => Promise<T>): Promise<T> {
        this.waiting++;
        try {
            return await request();
        } finally {
            this.waiting--;
        }
    }

    /** The action chosen, or null, which the server reads as none. */
    async ask<T>(show: AskUser<T>): Promise<T | null> {
        return (await show(this.waiting > 0)) ?? null;
    }
}
