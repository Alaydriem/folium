import { getCurrentWindow } from "@tauri-apps/api/window";
import { relaunch } from "@tauri-apps/plugin-process";
import type { WindowPort } from "./WindowPort";

export class TauriWindow implements WindowPort {
    minimize(): Promise<void> {
        return getCurrentWindow().minimize();
    }

    toggleMaximize(): Promise<void> {
        return getCurrentWindow().toggleMaximize();
    }

    close(): Promise<void> {
        return getCurrentWindow().close();
    }

    destroy(): Promise<void> {
        return getCurrentWindow().destroy();
    }

    restart(): Promise<void> {
        return relaunch();
    }

    onCloseRequested(handler: () => Promise<void>): Promise<() => void> {
        return getCurrentWindow().onCloseRequested(async (event) => {
            event.preventDefault();
            await handler();
        });
    }
}
