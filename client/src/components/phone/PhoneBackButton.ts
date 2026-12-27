import { warn } from "@charlesportwoodii/tauri-plugin-curia";
import { onBackButtonPress } from "@tauri-apps/api/app";

/**
 * The back button and gesture of Android. It is taken only while the page has something to go
 * back from, so that at the first place Android puts the app in the background.
 */
export class PhoneBackButton {
    private listener: Promise<{ unregister(): Promise<void> } | null> | null = null;

    constructor(private readonly back: () => void) {}

    take(wanted: boolean): void {
        if (wanted && !this.listener) {
            this.listener = onBackButtonPress(() => this.back()).catch(async () => {
                await warn("the back button was not taken");
                return null;
            });
        } else if (!wanted && this.listener) {
            const listener = this.listener;
            this.listener = null;
            void listener.then((held) => held?.unregister());
        }
    }
}
