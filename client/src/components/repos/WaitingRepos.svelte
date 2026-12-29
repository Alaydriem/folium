<script lang="ts">
    import PillButton from "../look/parts/PillButton.svelte";
    import type { ShellServices } from "../shell/ShellServices";
    import WaitingRow from "./WaitingRow.svelte";

    interface Props {
        services: ShellServices;
        onlook: (jobId: string) => void;
    }
    let { services, onlook }: Props = $props();

    const rows = $derived(services.repos.waiting.screen);
    const stored = $derived(services.repos.repos);
    const leave = () => services.repos.waiting.leave();
</script>

<div class="screen">
    <div class="page">
        <h1>Your notebooks</h1>
        <p class="intro">
            From your settings backup. Download the notebooks that you want on this phone.
        </p>
        <ul>
            {#each $rows ?? [] as repo (repo.id)}
                <WaitingRow {services} {repo} {onlook} />
            {/each}
        </ul>
        <p class="note">Your notes and your tokens are not in the backup.</p>
        {#if $stored.length}
            <div class="out">
                <PillButton label="Open Folium" onclick={leave} />
            </div>
        {:else}
            <button type="button" class="other" onclick={leave}>Set up another notebook</button>
        {/if}
    </div>
</div>

<style>
    .screen {
        height: 100%;
        overflow: auto;
    }

    .page {
        display: flex;
        flex-direction: column;
        gap: var(--size-18);
        max-width: calc(var(--size-300) + var(--size-300));
        margin: 0 auto;
        padding: var(--size-34) var(--size-18);
    }

    h1 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-24);
        font-weight: 700;
    }

    p {
        margin: 0;
        line-height: var(--leading-22);
    }

    .intro {
        color: var(--color-soft);
        font-size: var(--type-15);
    }

    ul {
        display: flex;
        flex-direction: column;
        gap: var(--size-12);
        margin: 0;
        padding: 0;
        list-style: none;
    }

    .note {
        color: var(--color-quiet);
        font-size: var(--type-14);
    }

    .out {
        display: flex;
        justify-content: flex-end;
    }

    .other {
        align-self: flex-start;
        min-height: var(--size-touch);
        color: var(--color-soft);
        font-size: var(--type-14);
    }
</style>
