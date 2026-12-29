<script lang="ts">
    import { onMount } from "svelte";
    import type { AuthorSetup } from "../../js/app/AuthorSetup";
    import Glyph from "../look/parts/Glyph.svelte";
    import InputField from "../look/parts/InputField.svelte";
    import PillButton from "../look/parts/PillButton.svelte";

    interface Props {
        setup: AuthorSetup;
        ondone: () => void;
    }
    let { setup, ondone }: Props = $props();

    let name = $state("");
    let email = $state("");
    let failure = $state("");
    const complete = $derived(!!name.trim() && !!email.trim());

    onMount(async () => {
        try {
            const found = await setup.suggested();
            name ||= found.name ?? "";
            email ||= found.email ?? "";
        } catch {
            // The fields stay empty.
        }
    });

    async function leave(keep: boolean): Promise<void> {
        failure = "";
        try {
            if (keep) await setup.save(name, email);
            await setup.done();
            ondone();
        } catch (error) {
            failure = String(error);
        }
    }
</script>

<form
    onsubmit={(event) => {
        event.preventDefault();
        if (complete) void leave(true);
    }}
>
    <h2>Your name and email address</h2>
    <p>Git writes them into every change that you sync.</p>
    <InputField label="Your name" placeholder="Your name" bind:value={name} autocomplete="name">
        {#snippet icon()}<Glyph name="pencil" />{/snippet}
    </InputField>
    <InputField
        kind="email"
        label="Your email address"
        placeholder="Your email address"
        bind:value={email}
        autocomplete="email"
    >
        {#snippet icon()}<Glyph name="pencil" />{/snippet}
    </InputField>
    {#if failure}<p class="failure" role="alert">{failure}</p>{/if}
    <div class="actions">
        <PillButton kind="quiet" label="Not now" onclick={() => leave(false)} />
        <PillButton type="submit" label="Continue" disabled={!complete} />
    </div>
</form>

<style>
    form {
        display: flex;
        flex-direction: column;
        gap: var(--size-12);
        padding: var(--size-20);
    }

    h2 {
        margin: 0;
        color: var(--color-ink);
        font-size: var(--type-19);
        font-weight: 700;
    }

    p {
        margin: 0;
        color: var(--color-soft);
        overflow-wrap: anywhere;
    }

    .failure {
        color: var(--color-clay);
    }

    .actions {
        display: flex;
        justify-content: flex-end;
        gap: var(--size-10);
    }

    @container folium (max-width: 559.98px) {
        form {
            padding-inline: var(--inset-phone);
        }
    }
</style>
