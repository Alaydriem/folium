<script lang="ts">
    import TabStrip from "../../../components/look/panels/TabStrip.svelte";
    import PageTab from "../../../components/look/rows/PageTab.svelte";

    interface Props {
        onselect: (id: string) => void;
        onclosetab: (id: string) => void;
    }
    let { onselect, onclosetab }: Props = $props();

    const tabs = [
        ["t1", "Water plan"],
        ["t2", "Tomato"],
    ];
    let active = $state("t1");

    function select(id: string): void {
        active = id;
        onselect(id);
    }
</script>

<TabStrip tabIds={tabs.map(([id]) => id)} {active} {onclosetab}>
    {#each tabs as [id, label] (id)}
        <PageTab {id} {label} selected={id === active} onselect={() => select(id)} />
    {/each}
</TabStrip>
