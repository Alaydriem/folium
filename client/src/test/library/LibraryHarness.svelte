<script lang="ts">
    import { untrack } from "svelte";
    import LibraryScreen from "../../components/screens/LibraryScreen.svelte";
    import { ShellContext } from "../../components/shell/ShellContext";
    import type { ShellServices } from "../../components/shell/ShellServices";

    interface Props {
        services: ShellServices;
        path?: string;
    }
    let { services, path = "" }: Props = $props();

    untrack(() => {
        ShellContext.provide(services);
        // The window reads the list of repos before it shows a screen.
        void services.repos.start();
    });
</script>

<LibraryScreen repoId="sample" {path} active />
