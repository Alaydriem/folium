<script lang="ts">
    import { onDestroy, type Snippet } from "svelte";
    import "../css/app.css";
    import { PageFaults } from "../js/app/reports/PageFaults";
    import { Api } from "../js/app/services/Api";

    interface Props {
        children?: Snippet;
    }
    let { children }: Props = $props();

    // Here and not on mount, so that a fault while the first screen is made is heard too.
    onDestroy(new PageFaults(new Api()).listen(window));
</script>

{@render children?.()}
