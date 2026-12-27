<script lang="ts">
    import { PhoneContext } from "./PhoneContext";
    import PhoneFolder from "./PhoneFolder.svelte";
    import PhoneHome from "./PhoneHome.svelte";
    import PhoneIdea from "./PhoneIdea.svelte";
    import PhoneInbox from "./PhoneInbox.svelte";

    const phone = PhoneContext.find()!;
    const state = phone.state;
    // A new idea lies over the place that it was started from.
    const page = $derived($state.place.view === "idea" ? $state.under : $state.place);
</script>

<!-- The screens stay under these pages, so that a note keeps its place. -->
{#if page.view === "files"}
    <div class="page"><PhoneHome /></div>
{:else if page.view === "folder"}
    <div class="page">
        {#key `${page.repoId}\n${page.path}`}
            <PhoneFolder repoId={page.repoId} path={page.path} />
        {/key}
    </div>
{:else if page.view === "inbox"}
    <div class="page"><PhoneInbox /></div>
{/if}
{#if $state.place.view === "idea"}
    <PhoneIdea onclose={() => void phone.back()} />
{/if}

<style>
    .page {
        position: absolute;
        inset: 0;
        z-index: 1;
    }

    /* A screen under the page keeps its place, and no part of it shows at the edges. */
    :global(.content > :has(~ .page)) {
        visibility: hidden;
    }
</style>
