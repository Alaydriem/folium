<script lang="ts">
    import { onMount } from "svelte";
    import type { AppSettings } from "../../js/bindings/AppSettings";
    import SettingLine from "../look/groups/SettingLine.svelte";
    import Switch from "../look/parts/Switch.svelte";
    import { ShellContext } from "../shell/ShellContext";

    interface Props {
        // Which of the two choices of a computer this line is.
        choice: "keep" | "start";
    }
    let { choice }: Props = $props();

    const id = $props.id();
    const { api, platform } = ShellContext.use();
    const words = $derived(
        {
            keep: {
                key: "keep_running",
                title: platform.mac ? "Keep Folium in the menu bar" : "Keep Folium by the clock",
                text: "Sync goes on. To stop Folium, choose Quit in its menu there.",
            },
            start: {
                key: "start_with_system",
                title: platform.mac ? "Start when you sign in" : "Start with Windows",
                text: platform.mac
                    ? "Folium starts in the menu bar, without a window."
                    : "Folium starts by the clock, without a window.",
            },
        }[choice] as { key: "keep_running" | "start_with_system"; title: string; text: string },
    );

    let on = $state<boolean>();
    let failure = $state("");

    onMount(async () => {
        try {
            show(await api.getAppSettings());
        } catch (error) {
            failure = String(error);
        }
    });

    function show(app: AppSettings): void {
        on = app[words.key];
    }

    async function change(wanted: boolean): Promise<void> {
        failure = "";
        try {
            const app = await api.getAppSettings();
            show(await api.setAppSettings({ ...app, [words.key]: wanted }));
        } catch (error) {
            failure = String(error);
        }
    }
</script>

<SettingLine id="{id}-choice" title={words.title} text={words.text}>
    {#snippet end()}
        <Switch
            label={words.title}
            on={on ?? choice === "keep"}
            aria-describedby="{id}-choice-text"
            onchange={change}
        />
    {/snippet}
</SettingLine>
{#if failure}<p role="alert">{failure}</p>{/if}

<style>
    p {
        margin: 0;
        padding: 0 var(--size-20) var(--size-14);
        color: var(--color-clay);
        overflow-wrap: anywhere;
    }
</style>
