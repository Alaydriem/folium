import "../js/polyfills";

// Tauri has no Node.js server, so the app is prerendered.
export const prerender = true;
export const ssr = false;
