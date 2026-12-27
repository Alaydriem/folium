// Mounts the real artifact frame over the running app, so the probe needs no page in a release.
import { mount, unmount } from "svelte";
import ArtifactFrame from "../../src/components/artifact/ArtifactFrame.svelte";

class FrameHarness {
    private mounted: ReturnType<typeof mount> | null = null;

    show(repoId: string, path: string): void {
        this.close();
        const host = document.createElement("div");
        host.id = "probe-host";
        host.style.cssText = "position:fixed;inset:0;z-index:100;background:var(--color-base)";
        document.body.appendChild(host);
        this.mounted = mount(ArtifactFrame, {
            target: host,
            props: { repoId, path, mode: "tab" },
        });
    }

    close(): void {
        if (this.mounted) void unmount(this.mounted);
        this.mounted = null;
        document.getElementById("probe-host")?.remove();
    }
}

Object.assign(window, { probeHarness: new FrameHarness() });
