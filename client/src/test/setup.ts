import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/svelte";
import { afterEach, vi } from "vitest";

// A `vi.mock` that nothing imports registers nothing, so the IPC mocks are imported here.
import "./tauri";

// happy-dom has no 2D context. Tests assert what was handed to a canvas, never what it painted.
const context2d = {
    canvas: null as unknown as HTMLCanvasElement,
    arc: vi.fn(),
    beginPath: vi.fn(),
    clearRect: vi.fn(),
    closePath: vi.fn(),
    fill: vi.fn(),
    fillRect: vi.fn(),
    fillText: vi.fn(),
    lineTo: vi.fn(),
    measureText: vi.fn(() => ({ width: 0 })),
    moveTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    restore: vi.fn(),
    save: vi.fn(),
    scale: vi.fn(),
    setLineDash: vi.fn(),
    setTransform: vi.fn(),
    stroke: vi.fn(),
    strokeText: vi.fn(),
    translate: vi.fn(),
    fillStyle: "",
    font: "",
    globalAlpha: 1,
    lineWidth: 1,
    shadowBlur: 0,
    shadowColor: "",
    strokeStyle: "",
    textAlign: "start",
    textBaseline: "alphabetic",
};

HTMLCanvasElement.prototype.getContext = vi.fn(() => context2d) as never;

// happy-dom refuses to set the picture of a drag, which every browser allows.
DataTransfer.prototype.setDragImage = () => {};

afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});
