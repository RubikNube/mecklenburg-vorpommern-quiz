import { createEvents } from "./events.js";
import { LAYERS, MAP_TOPICS } from "./game.js";
import { createMapZoom } from "./map-zoom.js";

const SVG_NS = "http://www.w3.org/2000/svg";
const LAYER_ORDER = ["map", "island", "lake", "river", "nature", "city", "sight"];

function svgNode(tag, attributes) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

function prepareMap(source) {
  const parsed = new DOMParser().parseFromString(source, "image/svg+xml").documentElement;
  const svg = svgNode("svg", { id: "mvMap", viewBox: parsed.getAttribute("viewBox") });
  if (parsed.localName !== "svg" || !parsed.hasAttribute("viewBox")) throw new Error("Invalid map");
  const sourceShapes = new Map(Array.from(parsed.children, shape => [shape.id, shape]));
  const layers = new Map();
  const targets = new Map();
  const sea = svgNode("text", { x: 340, y: 120, class: "seaLabel", "aria-hidden": "true" });
  sea.textContent = "OSTSEE";
  svg.append(sea);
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
        : id === "map" || id === topic || (id === "sight" && photoRevealed);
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
      const response = await fetch("./data/map.svg", { signal: loading.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      map = prepareMap(await response.text());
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
    if (!event.detail || topic === "map") return fallback;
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
