<script lang="ts">
    import ReposView from "../repos/ReposView.svelte";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
    }
    let {}: Props = $props();
</script>

<ReposView />
