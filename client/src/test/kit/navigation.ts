/**
 * `$app/navigation`, outside SvelteKit.
 *
 * Vitest runs the Svelte plugin, not the SvelteKit one, so a route component cannot be
 * imported without this.
 */
export const navigations: string[] = [];

export async function goto(url: string | URL, _opts?: { replace?: boolean }): Promise<void> {
    navigations.push(String(url));
}

export function refreshAll(): Promise<void> {
    return Promise.resolve();
}
