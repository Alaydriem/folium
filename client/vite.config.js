import adapter from "@sveltejs/adapter-static";
import { vitePreprocess } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { sveltekit } from "@sveltejs/kit/vite";

const host = process.env.TAURI_DEV_HOST;

// Origins allowed to read the dev server cross-origin: Vite's own default (localhost and its
// subdomains, which covers Android's `http://tauri.localhost`), the iOS webview, and a device
// that dials TAURI_DEV_HOST. Anything wider lets an unrelated page read the dev bundle.
const DEV_ORIGINS = [
    /^https?:\/\/(?:(?:[^:]+\.)?localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/,
    "tauri://localhost",
    ...(host ? [`http://${host}:1420`] : []),
];

// https://vitejs.dev/config/
export default defineConfig(async () => ({
    plugins: [
        sveltekit({
            preprocess: vitePreprocess(),
            // Tauri has no Node.js server, so the app is prerendered.
            adapter: adapter(),
            // An update arrives as a new binary; the bundle never changes under a running app.
            version: { pollInterval: 0 },
        }),
    ],

    build: {
        // Android 11 WebView is Chrome 87 to 90.
        target: ["es2020", "chrome87"],
    },

    // Route nodes are imported dynamically, so the scanner does not reach their imports at
    // start. A dependency found on the first navigation reloads the page in the middle of it.
    optimizeDeps: {
        include: [
            "@tauri-apps/api/core",
            "@tauri-apps/api/event",
            "@tauri-apps/plugin-os",
            "@tauri-apps/plugin-store",
            "@codemirror/autocomplete",
            "@codemirror/commands",
            "@codemirror/lang-markdown",
            "@codemirror/language",
            "@codemirror/language-data",
            "@codemirror/search",
            "@codemirror/state",
            "@codemirror/view",
            "@lezer/highlight",
            "@lezer/markdown",
            "d3-force",
            "d3-quadtree",
        ],
    },

    // Keep Rust errors on screen.
    clearScreen: false,
    server: {
        // Tauri expects a fixed port.
        port: 1420,
        strictPort: true,
        cors: { origin: DEV_ORIGINS },
        // Every interface: a host with two addresses can receive on either one.
        host: host ? true : false,
        hmr: host
            ? {
                  protocol: "ws",
                  host,
                  port: 1421,
              }
            : undefined,
        watch: {
            ignored: ["**/src-tauri/**"],
        },
    },
}));
