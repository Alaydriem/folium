<script lang="ts">
    import PopMenu from "../../../components/look/groups/PopMenu.svelte";
    import MenuItem from "../../../components/look/rows/MenuItem.svelte";

    interface Props {
        onclose: () => void;
    }
    let { onclose }: Props = $props();
</script>

<PopMenu label="Water plan" {onclose}>
    <MenuItem label="Pin" />
    <MenuItem label="Rename" />
</PopMenu>
