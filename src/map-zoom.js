const MAX_ZOOM = 4;
const STEP = 1.25;
const DRAG_THRESHOLD = 8;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// Fit the entire source map into any viewport without stretching it.
export function fitMapBounds(source, aspectRatio) {
  if (!Number.isFinite(aspectRatio) || aspectRatio <= 0) return { ...source };
  const width = Math.max(source.width, source.height * aspectRatio);
  const height = Math.max(source.height, source.width / aspectRatio);
  return {
    x: source.x - (width - source.width) / 2,
    y: source.y - (height - source.height) / 2,
    width,
    height,
  };
}

// Grow the phone viewport with the zoom until it fills the available height.
// Beyond that point, zooming crops the map vertically as well as horizontally.
function viewHeight(width, bounds) {
  const height = Math.min(bounds.height, width * (bounds.maxHeightRatio ?? bounds.height / bounds.width));
  return Math.max(height, width * (bounds.minHeightRatio ?? 0));
}

export function constrainView(view, bounds) {
  const width = clamp(view.width, bounds.width / MAX_ZOOM, bounds.width);
  const height = viewHeight(width, bounds);
  return {
    x: clamp(view.x, bounds.x, bounds.x + bounds.width - width),
    // Center the overview and keep its extra space outside the pannable area.
    y: height > bounds.height ? bounds.y + (bounds.height - height) / 2
      : clamp(view.y, bounds.y, bounds.y + bounds.height - height),
    width,
    height,
  };
}

// Anchor fractions describe a position in the visible viewport, not in map data.
export function zoomView(view, bounds, factor, anchor = { x: 0.5, y: 0.5 }) {
  const width = clamp(view.width / factor, bounds.width / MAX_ZOOM, bounds.width);
  const height = viewHeight(width, bounds);
  return constrainView({
    x: view.x + (view.width - width) * anchor.x,
    y: view.y + (view.height - height) * anchor.y,
    width,
    height,
  }, bounds);
}

export function panView(view, bounds, dx, dy) {
  return constrainView({ ...view, x: view.x + dx, y: view.y + dy }, bounds);
}

export function revealView(view, bounds, box, padding = 8) {
  // For a feature larger than the viewport, reveal its center rather than
  // jumping to a distant edge of a long river or a large region.
  const revealAxis = (start, size, featureStart, featureSize) => {
    if (featureSize + 2 * padding > size) {
      const center = featureStart + featureSize / 2;
      return center < start + padding || center > start + size - padding ? center - size / 2 : start;
    }
    if (featureStart - padding < start) return featureStart - padding;
    if (featureStart + featureSize + padding > start + size) return featureStart + featureSize + padding - size;
    return start;
  };
  return constrainView({
    ...view,
    x: revealAxis(view.x, view.width, box.x, box.width),
    y: revealAxis(view.y, view.height, box.y, box.height),
  }, bounds);
}

export function isDrag(start, current) {
  return Math.hypot(current.x - start.x, current.y - start.y) > DRAG_THRESHOLD;
}

const point = (event) => ({ x: event.clientX, y: event.clientY });
const midpoint = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

export function createMapZoom({ svg, host, zoomIn, zoomOut, resetButton, percentage }) {
  const original = svg.viewBox.baseVal;
  const sourceBounds = { x: original.x, y: original.y, width: original.width, height: original.height };
  const questionBar = document.querySelector(".questionBar");
  const panel = host.parentElement;
  const mapHeader = panel.querySelector(".mapHeader");
  const workspace = document.querySelector(".workspace");
  const topicLaunch = document.querySelector("#topicLaunch");
  const phone = window.matchMedia("(max-width: 600px)");
  const phoneLearning = () => phone.matches && document.body.classList.contains("learnMode");
  const compactMap = () => phoneLearning() || (phone.matches && document.body.classList.contains("mapQuestion"));
  function measureLayout() {
    const rect = svg.getBoundingClientRect();
    const compact = compactMap() && Boolean(rect.width && rect.height);
    const launchHeight = compact && document.body.classList.contains("learnMode")
      ? topicLaunch.getBoundingClientRect().height : 0;
    const chromeHeight = compact ? questionBar.getBoundingClientRect().height
      + parseFloat(getComputedStyle(workspace).rowGap) + panel.getBoundingClientRect().height - rect.height + launchHeight : 0;
    return { width: rect.width, height: rect.height, compact, chromeHeight,
      windowWidth: window.innerWidth, windowHeight: window.innerHeight };
  }

  function measureBounds({ width, height, compact, chromeHeight, windowHeight }) {
    if (!width || !height) return sourceBounds;
    if (!compact) return fitMapBounds(sourceBounds, width / height);
    const available = windowHeight - chromeHeight;
    const minHeightRatio = windowHeight * 0.6 / width;
    return { ...sourceBounds, minHeightRatio,
      maxHeightRatio: Math.max(minHeightRatio, sourceBounds.height / sourceBounds.width, available / width) };
  }

  let layout = measureLayout();
  let bounds = measureBounds(layout);
  let view = { ...bounds };
  let frameRatio = null;
  let resizeDeferred = false;
  let gesture = null;
  let pointerId = null;
  let suppressClickUntil = 0;
  let touchFrame = null;
  let pendingTouchPoints = null;
  const listeners = new AbortController();
  const on = (target, type, handler, options = {}) => target.addEventListener(type, handler, { ...options, signal: listeners.signal });

  function render(next, gestureCenter) {
    view = constrainView(next, bounds);
    const zoom = bounds.width / view.width;
    const ratio = bounds.maxHeightRatio ? view.width / view.height : null;
    const growing = ratio !== null && frameRatio !== null && ratio < frameRatio - 1e-8;
    if (ratio !== frameRatio) {
      frameRatio = ratio;
      if (ratio === null) svg.style.removeProperty("--view-ratio");
      else svg.style.setProperty("--view-ratio", String(ratio));
    }
    // A short page may initially leave the settings above the question.
    // Scroll only as far as necessary to expose the newly added map area.
    if (growing) {
      const overflow = panel.getBoundingClientRect().bottom - window.innerHeight;
      if (overflow > 0) window.scrollBy({ top: Math.ceil(overflow), behavior: "instant" });
    }
    const rect = gestureCenter ? svg.getBoundingClientRect() : null;
    if (rect?.width) {
      const scale = view.width / rect.width;
      view = constrainView({
        width: view.width,
        x: gesture.view.x + gesture.anchor.x * gesture.view.width - (gestureCenter.x - rect.left) * scale,
        y: gesture.view.y + gesture.anchor.y * gesture.view.height - (gestureCenter.y - rect.top) * scale,
      }, bounds);
    }
    const viewBox = `${view.x} ${view.y} ${view.width} ${view.height}`;
    if (svg.getAttribute("viewBox") !== viewBox) svg.setAttribute("viewBox", viewBox);
    host.classList.toggle("mapHost--zoomed", zoom > 1);
    zoomIn.disabled = zoom >= MAX_ZOOM;
    zoomOut.disabled = zoom <= 1;
    resetButton.disabled = zoom <= 1;
    const label = `${Math.round(zoom * 100)} %`;
    if (percentage.textContent !== label) percentage.textContent = label;
  }

  function anchorAt(position) {
    const rect = svg.getBoundingClientRect();
    return { x: (position.x - rect.left) / rect.width, y: (position.y - rect.top) / rect.height };
  }

  function blockClick() {
    suppressClickUntil = performance.now() + 700;
  }

  function clearGesture() {
    if (touchFrame !== null) cancelAnimationFrame(touchFrame);
    touchFrame = null;
    pendingTouchPoints = null;
    if (gesture?.moved) blockClick();
    gesture = null;
    const capturedPointer = pointerId;
    pointerId = null;
    if (capturedPointer !== null && svg.hasPointerCapture(capturedPointer)) svg.releasePointerCapture(capturedPointer);
    host.classList.remove("mapHost--dragging");
  }

  function begin(points, moved = false) {
    const center = points.length > 1 ? midpoint(points[0], points[1]) : points[0];
    gesture = {
      start: center,
      view: { ...view },
      anchor: anchorAt(center),
      distance: points.length > 1 ? distance(points[0], points[1]) : null,
      moved: moved || points.length > 1,
    };
  }

  function move(points) {
    if (!gesture) return;
    const center = points.length > 1 ? midpoint(points[0], points[1]) : points[0];
    gesture.moved ||= isDrag(gesture.start, center) || points.length > 1;
    if (!gesture.moved) return;
    let next = gesture.view;
    if (gesture.distance !== null && points.length > 1) {
      const factor = distance(points[0], points[1]) / Math.max(gesture.distance, 1);
      next = zoomView(next, bounds, Math.max(factor, 0.001), gesture.anchor);
    }
    render(next, center);
    host.classList.add("mapHost--dragging");
  }

  function reset() {
    cancel();
    if (resizeDeferred) resize();
    render(bounds);
  }

  function flushTouchMove() {
    if (touchFrame === null) return;
    cancelAnimationFrame(touchFrame);
    touchFrame = null;
    const points = pendingTouchPoints;
    pendingTouchPoints = null;
    move(points);
  }

  on(zoomIn, "click", () => render(zoomView(view, bounds, STEP)));
  on(zoomOut, "click", () => render(zoomView(view, bounds, 1 / STEP)));
  on(resetButton, "click", reset);

  // Capture before the game's delegated click listener. Keyboard activation
  // (detail === 0) must remain available immediately after a gesture.
  on(host, "click", (event) => {
    if (event.detail && (gesture?.moved || performance.now() < suppressClickUntil)) {
      event.preventDefault();
      event.stopImmediatePropagation();
    }
  }, { capture: true });

  on(svg, "pointerdown", (event) => {
    if (event.pointerType === "touch" || event.button !== 0 || !event.isPrimary) return;
    suppressClickUntil = 0;
    begin([point(event)]);
    pointerId = event.pointerId;
  });
  on(window, "pointermove", (event) => {
    if (event.pointerId !== pointerId || !gesture) return;
    if (isDrag(gesture.start, point(event))) {
      // Capture only once dragging starts, so normal clicks keep their target.
      if (!svg.hasPointerCapture(pointerId)) svg.setPointerCapture(pointerId);
      event.preventDefault();
    }
    move([point(event)]);
  });
  on(window, "pointerup", (event) => {
    if (event.pointerId !== pointerId) return;
    move([point(event)]);
    clearGesture();
  });
  on(svg, "pointercancel", (event) => {
    if (event.pointerId !== pointerId) return;
    blockClick();
    clearGesture();
  });
  on(svg, "lostpointercapture", (event) => {
    // Touch capture is implicit and can end while another finger still pans.
    if (event.pointerId === pointerId) clearGesture();
  });

  // Keep native page scrolling available at full-map view and at learning map edges.
  const touches = (event) => Array.from(event.touches, point).slice(0, 2);
  let touchActive = false;
  let touchOwned = false;
  let touchPanPending = false;
  on(svg, "touchstart", (event) => {
    const points = touches(event);
    // Single taps must retain native click/focus behavior, even when zoomed.
    if (points.length > 1 && event.cancelable) event.preventDefault();
    flushTouchMove();
    if (!touchActive) {
      suppressClickUntil = 0;
      touchPanPending = points.length === 1 && view.width < bounds.width && phoneLearning();
    }
    if (points.length > 1) touchPanPending = false;
    const moved = touchActive && gesture?.moved;
    touchActive = true;
    touchOwned ||= points.length > 1 || (view.width < bounds.width && !phoneLearning());
    begin(points, moved);
  }, { passive: false });
  on(svg, "touchmove", (event) => {
    if (!touchActive || !gesture) return;
    const points = touches(event);
    if (touchPanPending) {
      const dx = points[0].x - gesture.start.x;
      const dy = points[0].y - gesture.start.y;
      if (!dx && !dy) return;
      touchPanPending = false;
      // Decide on the first move so a swipe at an edge can scroll the page natively.
      const southEdge = bounds.y + bounds.height - view.height;
      touchOwned = Math.abs(dx) >= Math.abs(dy) || (dy > 0 ? view.y > bounds.y : view.y < southEdge);
    }
    if (touchOwned) {
      if (event.cancelable) event.preventDefault();
      pendingTouchPoints = points;
      if (touchFrame === null) touchFrame = requestAnimationFrame(flushTouchMove);
    } else {
      gesture.moved ||= isDrag(gesture.start, points[0]);
    }
  }, { passive: false });
  on(svg, "touchend", (event) => {
    if (!touchActive) return;
    flushTouchMove();
    // Rebase when a finger lifts so the remaining finger never causes a jump.
    if (event.touches.length) {
      begin(touches(event), gesture?.moved);
    } else {
      clearGesture();
      touchActive = false;
      touchOwned = false;
      touchPanPending = false;
      if (resizeDeferred) resize();
    }
  });
  on(svg, "touchcancel", () => {
    blockClick();
    cancel();
    if (resizeDeferred) resize();
  });

  on(svg, "wheel", (event) => {
    if (event.ctrlKey || event.metaKey || !event.deltaY || gesture) return;
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? svg.clientHeight : 1;
    const factor = Math.exp(-clamp(event.deltaY * unit, -100, 100) * 0.0025);
    const next = zoomView(view, bounds, factor, anchorAt(point(event)));
    if (next.width === view.width) return;
    event.preventDefault();
    render(next);
  }, { passive: false });

  on(host, "keydown", (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const pans = {
      ArrowLeft: [-view.width * 0.15, 0], ArrowRight: [view.width * 0.15, 0],
      ArrowUp: [0, -view.height * 0.15], ArrowDown: [0, view.height * 0.15],
    };
    if (event.key === "+" || event.key === "=") render(zoomView(view, bounds, STEP));
    else if (event.key === "-") render(zoomView(view, bounds, 1 / STEP));
    else if (event.key === "Home") reset();
    else if (pans[event.key] && view.width < bounds.width) render(panView(view, bounds, ...pans[event.key]));
    else return;
    event.preventDefault();
  });
  on(host, "focusin", (event) => {
    const feature = event.target.closest("[data-selectable]");
    if (feature) render(revealView(view, bounds, feature.firstElementChild.getBBox(), view.width * 0.02));
  });

  function cancel() {
    if (gesture) blockClick();
    clearGesture();
    touchActive = false;
    touchOwned = false;
    touchPanPending = false;
  }
  function resize() {
    const nextLayout = measureLayout();
    // Scrolling as the map grows can move the browser toolbar during a pinch.
    // Keep using the same bounds until the fingers lift if only the viewport height changed.
    resizeDeferred = touchOwned && layout.compact && nextLayout.compact
      && nextLayout.width === layout.width && nextLayout.windowWidth === layout.windowWidth
      && nextLayout.chromeHeight === layout.chromeHeight && nextLayout.windowHeight !== layout.windowHeight;
    if (resizeDeferred) return;
    layout = nextLayout;
    const nextBounds = measureBounds(layout);
    if (nextBounds.width === bounds.width && nextBounds.height === bounds.height
      && nextBounds.minHeightRatio === bounds.minHeightRatio && nextBounds.maxHeightRatio === bounds.maxHeightRatio) return;
    cancel();
    const zoom = bounds.width / view.width;
    const center = { x: view.x + view.width / 2, y: view.y + view.height / 2 };
    bounds = nextBounds;
    render(zoom <= 1 ? bounds : {
      x: center.x - bounds.width / zoom / 2,
      y: center.y - viewHeight(bounds.width / zoom, bounds) / 2,
      width: bounds.width / zoom,
    });
  }
  const resizeObserver = new ResizeObserver((entries) => {
    // In a compact map the SVG sets the host's height. Only its width is an input.
    if (layout.compact && compactMap()
      && entries.every(({ target, contentRect }) => target === host && contentRect.width === layout.width)) return;
    resize();
  });
  resizeObserver.observe(host);
  resizeObserver.observe(questionBar);
  resizeObserver.observe(mapHeader);
  resizeObserver.observe(topicLaunch);
  on(window, "blur", () => {
    cancel();
    if (resizeDeferred) resize();
  });
  on(window, "resize", resize);
  on(svg, "dragstart", (event) => event.preventDefault());
  render(view);

  return { reset, reveal(element) {
    if (element) render(revealView(view, bounds, element.getBBox(), view.width * 0.02));
  }, destroy() { resizeObserver.disconnect(); cancel(); listeners.abort(); } };
}
