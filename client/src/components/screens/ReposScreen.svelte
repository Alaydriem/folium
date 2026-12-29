<script lang="ts">
    import ReposView from "../repos/ReposView.svelte";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
    }
    let { active }: Props = $props();
</script>

<ReposView {active} />
