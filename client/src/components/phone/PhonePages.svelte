<script lang="ts">
    import { PhoneContext } from "./PhoneContext";
    import PhoneFiles from "./PhoneFiles.svelte";
    import PhoneIdea from "./PhoneIdea.svelte";
    import PhoneInbox from "./PhoneInbox.svelte";
    import type { PhonePlace } from "./PhonePlace";

    const phone = PhoneContext.find()!;
    const places = phone.state;
    // A new idea lies over the place that it was started from.
    const page = $derived($places.place.view === "idea" ? $places.under : $places.place);
    // The list stays once it was shown, so that it keeps its place while a screen lies over it.
    let files = $state.raw<Extract<PhonePlace, { view: "files" }> | null>(null);
    $effect.pre(() => {
        if (page.view === "files") files = page;
    });
    const front = $derived(page.view === "files");
</script>

<!-- The screens stay under these pages, so that a note keeps its place. -->
{#if files}
    <div class={front ? "page" : "kept"} inert={!front} aria-hidden={!front}>
        <PhoneFiles at={files.at} />
    </div>
{/if}
{#if page.view === "inbox"}
    <div class="page"><PhoneInbox /></div>
{/if}
{#if $places.place.view === "idea"}
    <PhoneIdea onclose={() => void phone.back()} />
{/if}

<style>
    .page,
    .kept {
        position: absolute;
        inset: 0;
        z-index: 1;
    }

    .kept {
        visibility: hidden;
    }

    /* A screen under the page keeps its place, and no part of it shows at the edges. */
    :global(.content > :has(~ .page)) {
        visibility: hidden;
    }
</style>
