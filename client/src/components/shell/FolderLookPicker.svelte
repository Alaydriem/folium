<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import type { LookColor, LookIcon } from "../../js/bindings";
    import IconPicker from "../look/panels/IconPicker.svelte";
    import type { GlyphName } from "../look/parts/GlyphName";
    import type { ShellServices } from "./ShellServices";

    interface Props {
        services: ShellServices;
        repoId: string;
        // The folder.
        path: string;
    }
    let { services, repoId, path }: Props = $props();

    const looks = $derived(services.looks.looks);
    const look = $derived($looks[repoId]?.folderOf(path) ?? { icon: null, color: null });
    // What the folder has of its own. A second press takes it away again.
    const own = $derived($looks[repoId]?.ownOf(path) ?? { icon: null, color: null });

    async function save(change: Promise<void>): Promise<void> {
        try {
            await change;
        } catch (error) {
            services.overlays.toast.show("Could not save the icon and color.");
            await warn("the look of a folder was not saved", {
                repo_id: repoId,
                error: String(error),
            });
        }
    }

    function icon(name: GlyphName): void {
        const next = name === own.icon ? null : (name as LookIcon);
        void save(services.looks.setIcon(repoId, path, next));
    }

    function color(name: LookColor): void {
        void save(services.looks.setColor(repoId, path, name === own.color ? null : name));
    }
</script>

<IconPicker
    title={path.slice(path.lastIndexOf("/") + 1)}
    icon={look.icon ?? "folder"}
    color={look.color}
    onicon={icon}
    oncolor={color}
/>
