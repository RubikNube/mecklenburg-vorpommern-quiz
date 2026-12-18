import { createEvents } from "./events.js";
import { LAYERS, MAP_TOPICS } from "./game.js";
import { createMapZoom } from "./map-zoom.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const LAYER_ORDER = ["map", "wbv", "island", "lake", "river", "nature", "city", "sight"];

function svgNode(tag, attributes) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function createNeighborContext() {
  const context = svgNode("g", { class: "neighborContext", role: "group", "aria-label": "Nachbarn von Mecklenburg-Vorpommern" });
  const borders = svgNode("g", { class: "neighborBorders", "aria-hidden": "true" });
  // Schematic extensions at the border junctions near Lauenburg, Dömitz and Neu Rosow.
  for (const d of [
    "M23.8 580.9 L-14 570 L-71 551",
    "M203.1 701.2 L225 718 L268 744 L312 777",
    "M1031 635.7 L1048 651 L1060 680 L1087 717",
  ]) borders.append(svgNode("path", { d }));
  context.append(borders);

  // Follow the Bay of Lübeck west of the Priwall, then the Polish Baltic and lagoon shores.
  const coasts = svgNode("g", { class: "neighborCoasts", "aria-hidden": "true" });
  for (const d of [
    "M121.1 322 Q114 324 110 320 L107 316 Q110 309 99 306 L91 303 " +
      "Q76 299 79 284 L84 268 Q88 258 83 250 L86 243 Q96 249 108 241 " +
      "L121 236 Q136 233 148 213 L157 196 Q164 184 160 173",
    "M992.8 364.5 Q1003 370 1012 368 L1013 373 M1017 373 L1016 368 " +
      "Q1039 371 1055 352 L1065 342 Q1086 319 1118 309",
    "M987.7 392.8 Q995 396 1001 390 L1009 387 L1017 392 L1025 389 " +
      "Q1035 395 1047 391 L1058 382 L1066 386 L1073 382 Q1082 380 1092 391",
    "M1003.8 426.4 Q1015 425 1021 431 L1030 428 Q1041 431 1046 440 " +
      "L1053 445 M1061 445 Q1060 433 1073 430 L1083 422 Q1087 414 1098 413",
  ]) coasts.append(svgNode("path", { d }));
  context.append(coasts);

  const labels = [
    { x: 3, y: 438, lines: ["Schleswig-", "Holstein"] },
    { x: 54, y: 690, lines: ["Niedersachsen"] },
    { x: 616, y: 749, lines: ["Brandenburg"] },
    { x: 1072, y: 483, lines: ["Polen"] },
  ];
  for (const { x, y, lines } of labels) {
    const label = svgNode("text", { x, y });
    label.textContent = lines[0];
    for (const line of lines.slice(1)) {
      const continuation = svgNode("tspan", { x, dy: 31 });
      continuation.textContent = line;
      label.append(continuation);
    }
    context.append(label);
  }
  return context;
}

function parseShapes(source) {
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
  if (parsed.localName !== "svg" || !parsed.hasAttribute("viewBox")) throw new Error("Invalid map");
  return Array.from(parsed.children, shape => [shape.id, shape]);
}

function prepareMap(sources) {
  // Frame the source's 1060 × 730 canvas with enough room for the neighboring areas.
  const svg = svgNode("svg", { id: "mvMap", viewBox: "-85 -15 1220 810" });
  const sourceShapes = new Map(sources.flatMap(parseShapes));
  const layers = new Map();
  const targets = new Map();
  const sea = svgNode("text", { x: 340, y: 120, class: "seaLabel", "aria-hidden": "true" });
  sea.textContent = "OSTSEE";
  svg.append(createNeighborContext(), sea);
  for (const topic of LAYER_ORDER) {
    const { kind } = LAYERS.find(layer => layer.id === topic);
    const layer = svgNode("g", { class: `mapLayer layer-${topic}`, "data-layer": topic });
    for (const target of MAP_TOPICS[topic]) {
      const shape = sourceShapes.get(target.code);
      if (shape?.localName !== (kind === "point" ? "circle" : "path")) {
        throw new Error(`Invalid shape for ${target.code}`);
      }
      const node = svgNode("g", {
        class: `mapTarget target-${kind}`, "data-code": target.code,
        "data-topic": topic, "aria-label": target.name,
      });
      const geometry = kind === "point"
        ? { cx: shape.getAttribute("cx"), cy: shape.getAttribute("cy"), r: 5.5 }
        : { d: shape.getAttribute("d") };
      const visible = svgNode(shape.localName, { ...geometry, id: target.code, class: "targetShape" });
      const hit = svgNode(shape.localName, { ...geometry, class: "targetHit", "aria-hidden": "true" });
      node.append(visible, hit);
      layer.append(node);
      targets.set(target.code, node);
    }
    layers.set(topic, layer);
    svg.append(layer);
  }
  return { svg, layers, targets };
}

export function createMapView({ getState, onSelect, onReady }) {
  const events = createEvents();
  const host = document.querySelector("#mapHost");
  const loading = new AbortController();
  let map;
  let zoom;

  function updateMapMode({ topic, learnTopics, game }) {
    if (!map) return;
    for (const [id, layer] of map.layers) {
      const learning = topic === "learn";
      const photoRevealed = topic === "photo" && Boolean(game?.answered || game?.finished);
      const visible = learning ? learnTopics[id].checked
        : (id === "map" && topic !== "wbv") || id === topic || (id === "sight" && photoRevealed);
      const selectable = visible && (learning || id === topic || (id === "sight" && photoRevealed));
      layer.classList.toggle("hidden", !visible);
      for (const target of layer.children) {
        target.toggleAttribute("data-selectable", selectable);
        if (selectable) {
          target.setAttribute("role", "button");
          target.setAttribute("tabindex", "0");
          target.removeAttribute("aria-hidden");
        } else {
          target.removeAttribute("role");
          target.removeAttribute("tabindex");
          target.setAttribute("aria-hidden", "true");
        }
      }
    }
  }

  async function loadMap() {
    try {
      const sources = await Promise.all(["map", "wbv"].map(async name => {
        const response = await fetch(`./data/${name}.svg`, { signal: loading.signal });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.text();
      }));
      map = prepareMap(sources);
      if (loading.signal.aborted) return;
      host.replaceChildren(map.svg);
      zoom = createMapZoom({
        svg: map.svg, host,
        zoomIn: document.querySelector("#mapZoomIn"),
        zoomOut: document.querySelector("#mapZoomOut"),
        resetButton: document.querySelector("#mapZoomReset"),
        percentage: document.querySelector("#mapZoomPercentage"),
      });
      updateMapMode(getState());
      onReady();
    } catch (error) {
      if (!loading.signal.aborted) {
        map = undefined;
        host.textContent = "Die Karte konnte nicht geladen werden. Bitte lade die Seite neu.";
        onReady();
      }
    } finally {
      host.removeAttribute("aria-busy");
    }
  }

  function pointerTarget(event, fallback) {
    const topic = fallback.dataset.topic;
    if (!event.detail || topic === "map" || topic === "wbv") return fallback;
    const matrix = map.svg.getScreenCTM();
    if (!matrix) return fallback;
    const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
    const candidates = Array.from(map.layers.get(topic).children).reverse();
    let closest = fallback;
    let distance = Infinity;
    for (const candidate of candidates) {
      const [shape, hit] = candidate.children;
      if (topic === "island" || topic === "lake") {
        if (shape.isPointInFill(point)) return candidate;
        continue;
      }
      if (!hit.isPointInStroke(point) && (shape.localName !== "circle" || !hit.isPointInFill(point))) continue;
      if (shape.localName === "circle") {
        const squared = (shape.cx.baseVal.value - point.x) ** 2 + (shape.cy.baseVal.value - point.y) ** 2;
        if (squared < distance) {
          closest = candidate;
          distance = squared;
        }
      } else {
        const length = shape.getTotalLength();
        const steps = Math.max(1, Math.ceil(length / 4));
        for (let step = 0; step <= steps; step++) {
          const sample = shape.getPointAtLength(length * step / steps);
          const squared = (sample.x - point.x) ** 2 + (sample.y - point.y) ** 2;
          if (squared < distance) {
            closest = candidate;
            distance = squared;
          }
        }
      }
    }
    return closest;
  }

  function select(node) {
    onSelect({ topic: node.dataset.topic, code: node.dataset.code });
  }
  events.on(host, "click", event => {
    const target = event.target.closest("[data-selectable]");
    if (target) select(pointerTarget(event, target));
  });
  events.on(host, "keydown", event => {
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target.closest("[data-selectable]");
    if (!target) return;
    event.preventDefault();
    if (!event.repeat) select(target);
  });
  return {
    loadMap, updateMapMode,
    get ready() { return Boolean(map); },
    resetMap() {
      host.querySelectorAll(".mapTarget:is(.correct, .wrong, .selected)").forEach(node => {
        node.classList.remove("correct", "wrong", "selected");
      });
    },
    highlight(code, state) { map?.targets.get(code)?.classList.add(state); },
    resetZoom() { zoom?.reset(); },
    reveal(code) {
      const target = map?.targets.get(code);
      if (target) zoom?.reveal(target.firstElementChild);
    },
    destroy() { loading.abort(); events.destroy(); zoom?.destroy(); },
  };
}
