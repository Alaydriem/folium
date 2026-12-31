<script lang="ts">
    import { warn } from "@charlesportwoodii/tauri-plugin-curia";
    import { onMount } from "svelte";
    import { FileOrder } from "../../js/app/files/FileOrder";
    import type { FileOrderChoice } from "../../js/app/files/FileOrderChoice";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import SettingSelect from "./SettingSelect.svelte";

    const { value: order } = FileOrder;
    const choices: { value: FileOrderChoice; label: string }[] = [
        { value: "name", label: "Name" },
        { value: "changed", label: "Last changed" },
    ];

    // The page can open before any list of files was read.
    onMount(() => void FileOrder.kept().catch(() => warn("the order of files was not read")));

    function keep(value: string): void {
        void FileOrder.keep(value as FileOrderChoice).catch(() =>
            warn("the order of files was not saved"),
        );
    }
</script>

<SettingLine title="Order of files" text="Folders come first. For this device.">
    {#snippet end()}
        <SettingSelect label="Order of files" value={$order} options={choices} onchange={keep} />
    {/snippet}
</SettingLine>
