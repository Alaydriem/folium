<script lang="ts">
    import ReposView from "../repos/ReposView.svelte";

    interface Props {
        repoId: string;
        path: string;
        active: boolean;
        shown?: boolean;
    }
    let { active, shown: onScreen = active }: Props = $props();
</script>

<ReposView active={onScreen} />
