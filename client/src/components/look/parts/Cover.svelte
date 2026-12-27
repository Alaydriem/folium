<script lang="ts">
    interface Props {
        // The address of the picture. Without one, a made-up sky and hills show.
        image?: string;
        // Fades into the page under it.
        fade?: boolean;
    }
    let { image = "", fade = true }: Props = $props();

    const id = $props.id();
</script>

<div class={["cover", { fade }]} aria-hidden="true">
    <div class="picture" style:background-image={image ? `url("${image}")` : null}>
        {#if !image}
            <svg viewBox="0 0 1200 420" preserveAspectRatio="xMidYMid slice">
                <defs>
                    <linearGradient id="{id}-sky" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0" class="high" />
                        <stop offset="0.5" class="middle" />
                        <stop offset="0.78" class="low" />
                    </linearGradient>
                </defs>
                <rect width="1200" height="420" fill="url(#{id}-sky)" />
                <circle class="sun" cx="830" cy="150" r="42" />
                <path class="far" d="M0 255Q170 175 330 240T700 225T1200 205V420H0Z" />
                <path class="between" d="M0 300Q240 220 470 285T900 270T1200 285V420H0Z" />
                <path class="near" d="M0 340Q300 290 620 335T1200 325V420H0Z" />
            </svg>
        {/if}
    </div>
</div>

<style>
    .cover {
        position: relative;
        flex: none;
        width: 100%;
        height: var(--cover-height, var(--size-300));
        overflow: hidden;
    }

    .picture {
        position: absolute;
        inset: 0;
        overflow: hidden;
        background-color: var(--color-surface);
        background-position: center;
        background-size: cover;
    }

    /*
     * The picture fades itself, so that the page under it shows through. It ends above the lower
     * edge, so that no line shows there.
     */
    .fade .picture {
        bottom: var(--size-4);
        -webkit-mask-image: var(--cover-fade);
        mask-image: var(--cover-fade);
    }

    svg {
        width: 100%;
        height: 100%;
    }

    .high {
        stop-color: var(--cover-sky-high);
    }

    .middle {
        stop-color: var(--cover-sky-middle);
    }

    .low {
        stop-color: var(--cover-sky-low);
    }

    .sun {
        fill: var(--cover-sun);
    }

    .far {
        fill: var(--cover-hill-far);
    }

    .between {
        fill: var(--cover-hill-middle);
    }

    .near {
        fill: var(--cover-hill-near);
    }
</style>
