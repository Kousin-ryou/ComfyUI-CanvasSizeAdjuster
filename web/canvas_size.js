import { app } from "../../scripts/app.js";

const PREVIEW_LIMIT = 2048;
const TARGETS = [512, 1024, 1536, PREVIEW_LIMIT];
const MULTIPLES = [8, 16, 32, 64];
const PRESETS = [
    "1:1",
    "4:3", "16:9", "2:1", "21:9",
    "3:4", "9:16", "1:2", "9:21",
].map((label) => {
    const [width, height] = label.split(":").map(Number);
    return { label, ratio: width / height };
});
const DEFAULT = { size: 1024, ratio: 1, scale: 1, multiple: 16, long_side: 1024, preset: null, precise: false };
const MAX_RATIO = 16;
const MIN_SCALE = 0.25;
const MAX_SCALE = 4;
const STACKED_PANEL_HEIGHT = 336;
const SIDE_BY_SIDE_PANEL_HEIGHT = 240;
const SIDE_BY_SIDE_WIDTH = 499;
const PORT_ROW_HEIGHT = 24;

const stylesheet = document.createElement("link");
stylesheet.rel = "stylesheet";
stylesheet.href = new URL("./canvas_size.css?layout=10", import.meta.url).href;
document.head.append(stylesheet);

function panelMinimumHeight(width) {
    return width >= SIDE_BY_SIDE_WIDTH ? SIDE_BY_SIDE_PANEL_HEIGHT : STACKED_PANEL_HEIGHT;
}

function clamp(value, min, max) {
    return Math.max(min, Math.min(max, value));
}

function decode(value) {
    try {
        const { size, ratio, scale, multiple: savedUnit, long_side = size, preset, precise } = JSON.parse(value);
        const multiple = savedUnit === 6 ? 8 : savedUnit;
        if (TARGETS.includes(size) && MULTIPLES.includes(multiple)
            && Number.isFinite(ratio) && ratio >= 1 / MAX_RATIO && ratio <= MAX_RATIO
            && Number.isFinite(scale) && scale >= MIN_SCALE && scale <= MAX_SCALE
            && Number.isFinite(long_side) && long_side > 0) {
            const locked = PRESETS.find((item) => item.label === preset && Math.abs(item.ratio - ratio) < 1e-9);
            const settings = { size, ratio, scale, multiple, long_side, preset: locked?.label ?? null, precise: precise === true };
            settings.long_side = boundedSide(settings);
            return settings;
        }
    } catch {
        // Empty widget values can occur while the graph is being configured.
    }
    return { ...DEFAULT };
}

function align(length, multiple) {
    return Math.max(1, Math.floor(length / multiple + 0.5)) * multiple;
}

function baseLimit({ size, ratio }) {
    return Math.min(PREVIEW_LIMIT, size * Math.sqrt(Math.max(ratio, 1 / ratio)));
}

function boundedSide(settings) {
    return clamp(settings.long_side, settings.precise ? 1 : settings.multiple, baseLimit(settings));
}

function frameDimensions(longSide, ratio) {
    const shortSide = longSide * Math.min(ratio, 1 / ratio);
    return ratio >= 1 ? [longSide, shortSide] : [shortSide, longSide];
}

function alignWithinBudget(width, height, unit, pixels, maxSide) {
    const budget = Math.floor(pixels + 1e-8);
    const limit = Math.min(Math.floor(maxSide / unit), Math.floor(budget / (unit * unit))) * unit;
    const w = Math.min(limit, align(width, unit));
    const h = Math.min(limit, align(height, unit));
    if (w * h <= budget) return [w, h];
    if (width === height) {
        const side = Math.floor(Math.sqrt(budget) / unit) * unit;
        return [side, side];
    }
    const narrower = Math.floor(budget / (h * unit)) * unit;
    const shorter = Math.floor(budget / (w * unit)) * unit;
    return (narrower - width) ** 2 + (h - height) ** 2 <= (w - width) ** 2 + (shorter - height) ** 2
        ? [narrower, h] : [w, shorter];
}

function measure(settings) {
    const { size, ratio, scale, multiple, precise } = settings;
    const shape = frameDimensions(boundedSide(settings), ratio);
    const pixels = size * size;
    const base = precise ? shape : alignWithinBudget(...shape, multiple, pixels, PREVIEW_LIMIT);
    const factor = Math.min(scale, PREVIEW_LIMIT / Math.max(...base));
    const scaled = base.map((length) => length * factor);
    const output = size === PREVIEW_LIMIT ? scaled.map((length) => align(length, multiple))
        : alignWithinBudget(...scaled, multiple, pixels * factor * factor, PREVIEW_LIMIT * Math.min(factor, 1));
    return { shape, base, output };
}

function editDimension(settings, index, value) {
    const { size, scale, multiple, preset, ratio } = settings;
    const output = measure(settings).output;
    if (!Number.isFinite(value)) return {};
    const target = Math.min(PREVIEW_LIMIT, align(value, multiple));
    if (target === output[index]) return {};

    const requested = clamp(target / scale, 1, PREVIEW_LIMIT);
    if (preset) {
        const factors = frameDimensions(1, ratio);
        return { precise: true, long_side: Math.min(baseLimit(settings), requested / factors[index]) };
    }
    const available = Math.min(PREVIEW_LIMIT, size * size / requested, requested * MAX_RATIO);
    const other = clamp(output[1 - index] / scale, Math.max(1, requested / MAX_RATIO), available);
    return {
        precise: true,
        ratio: clamp(index === 0 ? requested / other : other / requested, 1 / MAX_RATIO, MAX_RATIO),
        long_side: Math.max(requested, other),
    };
}

function stepWithinBudget(width, height, startWidth, startHeight, pixels) {
    if (width * height <= pixels) return [width, height];
    // When the pointer contracts one side, free that space before limiting the other side.
    if (width < startWidth) return [width, pixels / width];
    if (height < startHeight) return [pixels / height, height];
    if (pixels - startWidth * startHeight < 1e-6) return [startWidth, startHeight];
    const dx = width - startWidth;
    const dy = height - startHeight;
    let low = 0;
    let high = 1;
    // Intersect an outward movement with the boundary, without pulling either side inward.
    for (let i = 0; i < 20; i++) {
        const t = (low + high) / 2;
        if ((startWidth + dx * t) * (startHeight + dy * t) <= pixels) low = t;
        else high = t;
    }
    return [startWidth + dx * low, startHeight + dy * low];
}

function formatRatio(ratio) {
    return ratio >= 1 ? `${Number(ratio.toFixed(2))}:1` : `1:${Number((1 / ratio).toFixed(2))}`;
}

function updateOutputNames(graph) {
    for (const node of graph.nodes ?? []) {
        if (node.type !== "CanvasSizeAdjuster") continue;
        const [width, height] = node.outputs ?? [];
        if (width?.name === "width") width.name = "Width";
        if (height?.name === "height") height.name = "Height";
        if (node.inputs) node.inputs = node.inputs.filter((input) => input.name !== "settings" || input.link != null);
    }
    for (const subgraph of graph.definitions?.subgraphs ?? []) updateOutputNames(subgraph);
}

function createWidget(node, name) {
    const shell = document.createElement("div");
    shell.className = "canvas-size-shell";
    shell.style.setProperty("--cs-panel-min-height", `${STACKED_PANEL_HEIGHT}px`);
    shell.style.setProperty("--cs-port-row-height", `${PORT_ROW_HEIGHT}px`);
    shell.innerHTML = `
        <div class="cs-output-values">
            <label class="cs-output-value cs-output-width">
                <span>Width</span><input type="number" min="8" aria-label="Final width in pixels">
            </label>
            <label class="cs-output-value cs-output-height">
                <span>Height</span><input type="number" min="8" aria-label="Final height in pixels">
            </label>
        </div>
        <div class="canvas-size-panel"></div>`;
    const panel = shell.querySelector(".canvas-size-panel");
    panel.innerHTML = `
        <div class="cs-layout">
            <div class="cs-preview-slot">
                <div class="cs-preview">
                    <div class="cs-view" tabindex="0" role="slider" aria-label="Aspect ratio"
                         aria-valuemin="${1 / MAX_RATIO}" aria-valuemax="${MAX_RATIO}"
                         title="2048 × 2048 preview. Drag to change aspect ratio.">
                        <div class="cs-frame" aria-hidden="true">
                            <span class="cs-grip" title="Drag to resize the frame"></span>
                        </div>
                    </div>
                </div>
            </div>
            <div class="cs-controls">
                <div class="cs-limit">
                    <span class="cs-field-label">Max Pixels</span>
                    <div class="cs-targets" role="group" aria-label="Maximum total pixels before Multiplier">
                        ${TARGETS.map((size) => `<button type="button" data-size="${size}" title="${size} × ${size} pixel budget before Multiplier">${size}²</button>`).join("")}
                    </div>
                </div>
                <div class="cs-result">
                    <output class="cs-dimensions" aria-label="Output width by height"></output>
                    <output class="cs-ratio" aria-label="Output aspect ratio" title="Output aspect ratio after alignment"></output>
                </div>
                <section class="cs-preset-section" aria-label="Ratio presets">
                    <div class="cs-preset-heading">Ratio Presets</div>
                    <div class="cs-presets">
                        ${PRESETS.map(({ label, ratio }, index) => `
                            <button type="button" data-preset="${index}" title="${label} aspect ratio">
                                <span class="cs-thumbnail" aria-hidden="true" style="--shape:${ratio}"></span>
                                <span>${label}</span>
                            </button>`).join("")}
                    </div>
                </section>
                <div class="cs-fields">
                    <div>
                        <span class="cs-field-label">Pixel Unit</span>
                        <div class="cs-slider cs-multiple">
                            <div class="cs-stops" aria-hidden="true">${MULTIPLES.map((value) => `<span>${value}</span>`).join("")}</div>
                            <input type="range" min="0" max="${MULTIPLES.length - 1}" step="1" aria-label="Pixel Unit" title="Width and height are multiples of this pixel unit">
                        </div>
                    </div>
                    <div>
                        <span class="cs-field-label">Multiplier</span>
                        <div class="cs-slider cs-scale">
                            <button type="button" data-step="-1" aria-label="Decrease multiplier">‹</button>
                            <div class="cs-scale-center">
                                <input type="number" min="${MIN_SCALE}" max="${MAX_SCALE}" step="0.01" readonly
                                       aria-label="Multiplier" title="Drag to adjust, or click to enter a multiplier">
                                <span class="cs-scale-display" aria-hidden="true"></span>
                            </div>
                            <button type="button" data-step="1" aria-label="Increase multiplier">›</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>`;

    const editors = [...shell.querySelectorAll(".cs-output-value input")];
    const targets = panel.querySelectorAll("[data-size]");
    const presets = panel.querySelectorAll("[data-preset]");
    const view = panel.querySelector(".cs-view");
    const frame = panel.querySelector(".cs-frame");
    const grip = panel.querySelector(".cs-grip");
    const sizeText = panel.querySelector(".cs-dimensions");
    const ratioText = panel.querySelector(".cs-ratio");
    const multiple = panel.querySelector(".cs-multiple input");
    const stops = panel.querySelectorAll(".cs-stops span");
    const scale = panel.querySelector(".cs-scale input");
    const scaleDisplay = panel.querySelector(".cs-scale-display");
    let state = { ...DEFAULT };
    let drag;
    let scaleDrag;
    let activeEditor;

    function renderFrame(width, height) {
        frame.style.width = `${width * 100 / PREVIEW_LIMIT}%`;
        frame.style.height = `${height * 100 / PREVIEW_LIMIT}%`;
    }

    function render(settings, live = false) {
        const { size, ratio, scale: factor, multiple: step, preset } = settings;
        const { shape, base, output } = measure(settings);
        const [width, height] = output;
        sizeText.textContent = `${width} × ${height}`;
        ratioText.textContent = formatRatio(width / height);
        const maxOutputSide = Math.min(PREVIEW_LIMIT, (preset ? baseLimit(settings) : PREVIEW_LIMIT) * factor);
        const maxOutput = preset ? frameDimensions(maxOutputSide, ratio) : [maxOutputSide, maxOutputSide];
        editors.forEach((editor, index) => {
            editor.min = step;
            editor.step = step;
            editor.max = align(maxOutput[index], step);
            if (editor !== activeEditor) editor.value = output[index];
        });
        const preview = live || size < PREVIEW_LIMIT ? shape
            : preset ? frameDimensions(Math.min(baseLimit(settings), Math.max(...base)), ratio) : base;
        renderFrame(...preview);
        if (live) return;

        view.setAttribute("aria-label", preset ? "Longest side" : "Aspect ratio");
        view.setAttribute("aria-valuemin", preset ? step : 1 / MAX_RATIO);
        view.setAttribute("aria-valuemax", preset ? align(baseLimit(settings), step) : MAX_RATIO);
        view.setAttribute("aria-valuenow", preset ? Math.round(Math.max(...base)) : ratio);
        view.setAttribute("aria-valuetext", preset ? `${Math.round(Math.max(...base))} pixels` : formatRatio(ratio));
        view.title = preset ? "2048 × 2048 preview. Drag to resize at the locked ratio." : "2048 × 2048 preview. Drag to change aspect ratio.";

        for (const button of presets) {
            button.setAttribute("aria-pressed", PRESETS[Number(button.dataset.preset)].label === preset);
        }
        for (const target of targets) {
            target.setAttribute("aria-pressed", Number(target.dataset.size) === size);
        }

        const stop = MULTIPLES.indexOf(step);
        stops.forEach((element, index) => element.classList.toggle("cs-active", index === stop));
        multiple.parentElement.style.setProperty("--cs-stop", stop);
        multiple.value = stop;
        multiple.setAttribute("aria-valuetext", `${step} pixels`);
        scaleDisplay.textContent = `${factor}×`;
        if (scale.readOnly) scale.value = factor;
    }

    const widget = node.addDOMWidget(name, "CANVAS_SIZE_SETTINGS", shell, {
        getValue: () => JSON.stringify(state),
        setValue: (value) => {
            state = decode(value);
            render(state);
        },
        getMinHeight: () => {
            const width = shell.offsetWidth || node.size[0] - 24;
            const portRow = shell.classList.contains("cs-ports-aligned") ? 0 : PORT_ROW_HEIGHT;
            return panelMinimumHeight(width) + portRow;
        },
        margin: 0,
        serialize: true,
        hideOnZoom: false,
        hideInPanel: true,
    });

    const layoutObserver = new ResizeObserver(([entry]) => {
        const { width } = entry.contentRect;
        if (width > 0) {
            shell.classList.toggle("cs-side-by-side", width >= SIDE_BY_SIDE_WIDTH);
            shell.style.setProperty("--cs-panel-min-height", `${panelMinimumHeight(width)}px`);
        }
        const graphNode = shell.closest(".lg-node");
        const ports = graphNode && [0, 1].map((index) =>
            graphNode.querySelector(`.lg-slot--output [data-slot-key$="-out-${index}"]`));
        const bounds = shell.getBoundingClientRect();
        const aligned = Boolean(bounds.width && ports?.every(Boolean));
        shell.classList.toggle("cs-ports-aligned", aligned);
        if (!aligned) return;

        // Ports and the DOM widget share the canvas transform but have separate layout boxes.
        const unit = shell.offsetWidth / bounds.width;
        ports.forEach((port, index) => {
            const dot = port.getBoundingClientRect();
            const editor = editors[index].parentElement;
            const right = (bounds.right - dot.left - dot.width / 2) * unit;
            editor.style.top = `${(dot.top + dot.height / 2 - bounds.top) * unit}px`;
            editor.style.right = `calc(${right}px + var(--cs-port-dot-gap))`;
        });
    });
    layoutObserver.observe(shell);
    const removeWidget = widget.onRemove?.bind(widget);
    widget.onRemove = () => {
        layoutObserver.disconnect();
        removeWidget?.();
    };

    function commit(change) {
        const previous = widget.value;
        const settings = { ...state, ...change };
        settings.long_side = boundedSide(settings);
        const next = JSON.stringify(settings);
        if (next === previous) {
            render(state);
            return;
        }
        const graph = node.graph;
        graph?.beforeChange(node);
        widget.value = next;
        node.onWidgetChanged?.(name, next, previous, widget);
        graph?.afterChange(node);
        node.setDirtyCanvas(true);
    }

    editors.forEach((editor, index) => {
        editor.addEventListener("focus", () => {
            activeEditor = editor;
            editor.select();
        });
        editor.addEventListener("input", () => render({ ...state, ...editDimension(state, index, editor.valueAsNumber) }));
        editor.addEventListener("blur", () => {
            if (activeEditor !== editor) return;
            activeEditor = undefined;
            commit(editDimension(state, index, editor.valueAsNumber));
        });
        editor.addEventListener("keydown", (event) => {
            if (event.key === "Enter") {
                event.preventDefault();
                editor.blur();
            } else if (event.key === "Escape") {
                activeEditor = undefined;
                render(state);
                editor.blur();
            }
        });
    });

    for (const target of targets) {
        target.addEventListener("click", () => {
            const size = Number(target.dataset.size);
            commit({ size, long_side: state.long_side * baseLimit({ ...state, size }) / baseLimit(state) });
        });
    }
    for (const button of presets) {
        button.addEventListener("click", () => {
            const { label, ratio } = PRESETS[Number(button.dataset.preset)];
            commit({ ratio, preset: state.preset === label ? null : label });
        });
    }

    multiple.addEventListener("input", () => render({ ...state, multiple: MULTIPLES[multiple.valueAsNumber] }));
    multiple.addEventListener("change", () => commit({ multiple: MULTIPLES[multiple.valueAsNumber] }));

    function normalizeScale(value) {
        if (!Number.isFinite(value)) return state.scale;
        return clamp(Math.round(value * 100) / 100, MIN_SCALE, MAX_SCALE);
    }

    function editScale() {
        scale.readOnly = false;
        scale.select();
    }

    for (const button of panel.querySelectorAll("[data-step]")) {
        button.addEventListener("click", () => commit({ scale: normalizeScale(state.scale + Number(button.dataset.step) * 0.05) }));
    }
    scale.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || !scale.readOnly || scaleDrag) return;
        event.preventDefault();
        scale.focus({ preventScroll: true });
        scaleDrag = { id: event.pointerId, x: event.clientX, value: state.scale, moved: false };
        scale.setPointerCapture(event.pointerId);
    });
    scale.addEventListener("pointermove", (event) => {
        if (event.pointerId !== scaleDrag?.id) return;
        const delta = event.clientX - scaleDrag.x;
        if (!scaleDrag.moved && Math.abs(delta) < 4) return;
        scaleDrag.moved = true;
        const unit = scale.clientWidth / scale.getBoundingClientRect().width;
        scaleDrag.value = normalizeScale(state.scale + delta * unit * 0.01);
        render({ ...state, scale: scaleDrag.value });
    });
    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        scale.addEventListener(type, (event) => {
            if (event.pointerId !== scaleDrag?.id) return;
            const { moved, value } = scaleDrag;
            scaleDrag = undefined;
            if (type !== "pointerup") render(state);
            else if (moved) commit({ scale: value });
            else editScale();
        });
    }
    scale.addEventListener("blur", () => {
        if (scale.readOnly) return;
        scale.readOnly = true;
        commit({ scale: normalizeScale(scale.valueAsNumber) });
    });
    scale.addEventListener("keydown", (event) => {
        if (event.key === "Enter") {
            event.preventDefault();
            if (scale.readOnly) editScale();
            else scale.blur();
        } else if (event.key === "Escape" && !scale.readOnly) {
            scale.readOnly = true;
            render(state);
            scale.blur();
        } else if (scale.readOnly && ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"].includes(event.key)) {
            event.preventDefault();
            const direction = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : -1;
            commit({ scale: normalizeScale(state.scale + direction * 0.01) });
        }
    });

    view.addEventListener("pointerdown", (event) => {
        if (event.button !== 0 || drag) return;
        event.preventDefault();
        view.focus({ preventScroll: true });
        const bounds = view.getBoundingClientRect();
        const box = frame.getBoundingClientRect();
        const unit = PREVIEW_LIMIT / bounds.width;
        const incremental = state.size < PREVIEW_LIMIT && (event.target === grip || Boolean(state.preset));
        const width = box.width * unit;
        const height = box.height * unit;
        // Changing presets can leave an earlier shape on screen while its transition finishes.
        const fit = incremental ? Math.min(1, state.size / Math.sqrt(width * height)) : 1;
        drag = {
            id: event.pointerId, x: event.clientX, y: event.clientY,
            unit: unit * (incremental ? Math.sqrt(state.size / PREVIEW_LIMIT) : 1),
            width: width * fit, height: height * fit, incremental,
            ratio: state.ratio, longSide: state.long_side, resize: event.target === grip,
        };
        view.setPointerCapture(event.pointerId);
    });

    view.addEventListener("pointermove", (event) => {
        if (event.pointerId !== drag?.id) return;
        const dx = (event.clientX - drag.x) * drag.unit;
        const dy = (event.clientY - drag.y) * drag.unit;
        if (drag.incremental) {
            if (dx === 0 && dy === 0) return;
            // Discard overshoot so the next inward movement takes effect immediately.
            drag.x = event.clientX;
            drag.y = event.clientY;
        }
        const min = state.precise ? 1 : state.multiple;
        const limit = baseLimit(state);
        if (state.preset) {
            const [x, y] = frameDimensions(1, state.ratio);
            const delta = 2 * (dx * x + dy * y) / (x * x + y * y);
            drag.longSide = clamp(Math.max(drag.width, drag.height) + delta, min, limit);
        } else if (drag.resize) {
            const targetWidth = clamp(drag.width + 2 * dx, min, PREVIEW_LIMIT);
            const targetHeight = clamp(drag.height + 2 * dy, min, PREVIEW_LIMIT);
            const [width, height] = drag.incremental
                ? stepWithinBudget(targetWidth, targetHeight, drag.width, drag.height, state.size * state.size)
                : [targetWidth, targetHeight];
            drag.ratio = clamp(width / height, 1 / MAX_RATIO, MAX_RATIO);
            drag.longSide = Math.min(Math.max(width, height), baseLimit({ size: state.size, ratio: drag.ratio }));
        } else {
            const change = (3 * dx - 2 * dy) / PREVIEW_LIMIT;
            drag.ratio = clamp(state.ratio * Math.exp(change), 1 / MAX_RATIO, MAX_RATIO);
        }
        if (drag.incremental) {
            [drag.width, drag.height] = frameDimensions(drag.longSide, drag.ratio);
        }
        view.classList.add("cs-dragging");
        render({ ...state, ratio: drag.ratio, long_side: drag.longSide }, true);
    });

    for (const type of ["pointerup", "pointercancel", "lostpointercapture"]) {
        view.addEventListener(type, (event) => {
            if (event.pointerId !== drag?.id) return;
            const previous = drag;
            drag = undefined;
            view.classList.remove("cs-dragging");
            if (type === "pointerup") {
                commit({ ratio: previous.ratio, long_side: previous.longSide });
            } else {
                render(state);
            }
        });
    }

    view.addEventListener("keydown", (event) => {
        const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
        if (direction && !state.preset) {
            event.preventDefault();
            const factor = Math.exp(direction * (event.shiftKey ? 0.12 : 0.02));
            commit({ ratio: clamp(state.ratio * factor, 1 / MAX_RATIO, MAX_RATIO) });
        } else if (direction || ["+", "=", "-"].includes(event.key)) {
            event.preventDefault();
            const step = direction || (event.key === "-" ? -1 : 1);
            commit({ long_side: (Math.round(state.long_side / state.multiple) + step) * state.multiple });
        }
    });
    for (const type of ["pointerdown", "click", "dblclick", "keydown", "keyup"]) {
        shell.addEventListener(type, (event) => event.stopPropagation());
    }
    render(state);

    return { widget, minWidth: 328 };
}

app.registerExtension({
    name: "CanvasSizeAdjuster.Controls",
    beforeConfigureGraph: updateOutputNames,
    loadedGraphNode(node) {
        if (node.type !== "CanvasSizeAdjuster") return;
        const index = node.inputs.findIndex((input) => input.name === "settings");
        if (index !== -1) node.removeInput(index);
    },
    getCustomWidgets() {
        return { CANVAS_SIZE_SETTINGS: createWidget };
    },
});
