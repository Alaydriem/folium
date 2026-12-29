import { getCurrentWindow } from "@tauri-apps/api/window";
import type { Api } from "../../js/app/services/Api";
import type { WindowPort } from "./WindowPort";

export class TauriWindow implements WindowPort {
    constructor(private readonly api: Pick<Api, "restartApp">) {}

    minimize(): Promise<void> {
        return getCurrentWindow().minimize();
    }

    toggleMaximize(): Promise<void> {
        return getCurrentWindow().toggleMaximize();
    }

    startDragging(): Promise<void> {
        return getCurrentWindow().startDragging();
    }

    close(): Promise<void> {
        return getCurrentWindow().close();
    }

    destroy(): Promise<void> {
        return getCurrentWindow().destroy();
    }

    restart(): Promise<void> {
        return this.api.restartApp();
    }

    onCloseRequested(handler: () => Promise<void>): Promise<() => void> {
        return getCurrentWindow().onCloseRequested(async (event) => {
            event.preventDefault();
            await handler();
        });
    }
}
