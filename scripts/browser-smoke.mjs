import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { extname, join, resolve, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const dist = fileURLToPath(new URL("../dist/", import.meta.url));
const types = {
  ".html": "text/html", ".js": "text/javascript", ".css": "text/css",
  ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".png": "image/png",
  ".webmanifest": "application/manifest+json", ".txt": "text/plain",
};
let blockPhotos = false;
let serving = true;
let oldBuild = true;
const server = createServer(async (request, response) => {
  const relative = new URL(request.url, "http://localhost").pathname.replace(/^\/mv-quiz\//, "");
  const filename = resolve(dist, relative || "index.html");
  if (!serving || !filename.startsWith(dist.endsWith(sep) ? dist : dist + sep)
    || (blockPhotos && relative.startsWith("assets/media/sight-"))) {
    response.writeHead(404).end();
    return;
  }
  const status = await stat(filename).catch(() => null);
  if (!status?.isFile()) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    "Content-Type": types[extname(filename)] ?? "application/octet-stream",
    "Cache-Control": "no-store",
  });
  if (oldBuild && relative === "sw.js") {
    const worker = await readFile(filename, "utf8");
    response.end(worker.replace(/const VERSION = "[^"]+"/, 'const VERSION = "previous-build"')
      .replace("await self.skipWaiting();", ""));
    return;
  }
  if (oldBuild && relative === "styles.css") {
    const css = await readFile(filename, "utf8");
    response.end(css + "\n:root { --old-map-outline: 1; } .mapTarget:focus-visible { outline: 2px solid #876025; }");
    return;
  }
  createReadStream(filename).pipe(response);
});
await new Promise((resolveListen, rejectListen) => {
  server.once("error", rejectListen);
  server.listen(0, "127.0.0.1", resolveListen);
});
const app = `http://127.0.0.1:${server.address().port}/mv-quiz/`;
const profile = await mkdtemp(join(tmpdir(), "mvquiz-chromium-"));
const browser = spawn(process.env.CHROMIUM ?? "chromium", [
  "--headless", "--no-first-run", "--no-default-browser-check",
  "--disable-background-networking", "--disable-dev-shm-usage",
  "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank",
], { stdio: ["ignore", "ignore", "pipe"] });
let browserErrors = "";
browser.stderr.on("data", data => { browserErrors += data; });
browser.on("error", error => { browserErrors += error.message; });

let socket;
try {
  const debugPortFile = join(profile, "DevToolsActivePort");
  let port;
  for (let attempt = 0; attempt < 100 && !port; attempt++) {
    port = (await readFile(debugPortFile, "utf8").catch(() => "")).split("\n")[0];
    if (!port) await delay(50);
  }
  assert.ok(port, `Chromium failed to start.\n${browserErrors}`);
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find(target => target.type === "page").webSocketDebuggerUrl);
  await new Promise((ready, fail) => {
    socket.addEventListener("open", ready, { once: true });
    socket.addEventListener("error", fail, { once: true });
  });

  let nextId = 0;
  const pending = new Map();
  const exceptions = [];
  let loaded;
  socket.addEventListener("message", event => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const request = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) request.reject(new Error(message.error.message));
      else request.resolve(message.result);
    }
    if (message.method === "Page.loadEventFired") loaded?.();
    if (message.method === "Runtime.exceptionThrown") {
      const { exceptionDetails } = message.params;
      exceptions.push(exceptionDetails.exception?.description ?? exceptionDetails.text);
    }
  });

  function command(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }

  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (result.exceptionDetails) throw new Error(result.exceptionDetails.exception?.description ?? result.exceptionDetails.text);
    return result.result.value;
  }

  async function waitFor(expression) {
    for (let attempt = 0; attempt < 180; attempt++) {
      if (await evaluate(expression)) return;
      await delay(50);
    }
    throw new Error(`Timed out: ${expression}`);
  }

  async function navigate(reload = false, url = app) {
    const pageLoaded = new Promise(resolve => { loaded = resolve; });
    await (reload ? command("Page.reload") : command("Page.navigate", { url }));
    await Promise.race([pageLoaded, delay(10_000, undefined, { ref: false }).then(() => { throw new Error("Page did not load"); })]);
    loaded = undefined;
    await waitFor('document.querySelector("#mvMap") && !document.querySelector("#mapHost").hasAttribute("aria-busy")');
  }

  const click = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).click()`);
  const read = selector => evaluate(`document.querySelector(${JSON.stringify(selector)}).textContent.trim()`);
  const active = () => evaluate('document.querySelector("input[name=mode]:checked").value');

  const deviceTheme = value => command("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value }],
  });
  const chooseTheme = value => evaluate(`(() => {
    const select = document.querySelector("#theme");
    select.value = ${JSON.stringify(value)};
    select.dispatchEvent(new Event("change", { bubbles: true }));
  })()`);
  async function checkTheme(preference, scheme) {
    await waitFor(`getComputedStyle(document.documentElement).colorScheme === "${scheme}"`);
    assert.equal(await evaluate('document.querySelector("#theme").value'), preference);
    assert.equal(await evaluate(`document.querySelector('meta[name="theme-color"]').content`),
      await evaluate('getComputedStyle(document.documentElement).getPropertyValue("--page").trim()'));
  }

  async function checkNeighborContext() {
    const context = await evaluate(`(() => {
      const layer = document.querySelector(".neighborContext");
      const mapBounds = layer.ownerSVGElement.getBoundingClientRect();
      const labels = [...layer.querySelectorAll("text")];
      return {
        labels: labels.map(label => label.textContent),
        allLabelsFit: labels.every(label => {
          const box = label.getBoundingClientRect();
          return box.width > 0 && box.height > 0 && box.left >= mapBounds.left && box.top >= mapBounds.top
            && box.right <= mapBounds.right && box.bottom <= mapBounds.bottom;
        }),
        borders: layer.querySelectorAll(".neighborBorders path").length,
        coasts: layer.querySelectorAll(".neighborCoasts path").length,
        pointerEvents: getComputedStyle(layer).pointerEvents,
        selectable: Boolean(layer.querySelector("[data-selectable], [tabindex]")),
      };
    })()`);
    assert.deepEqual(context, {
      labels: ["Schleswig-Holstein", "Niedersachsen", "Brandenburg", "Polen"],
      allLabelsFit: true,
      borders: 3,
      coasts: 4,
      pointerEvents: "none",
      selectable: false,
    });
  }

  async function chooseMode(mode) {
    if (await evaluate('!document.querySelector("#topicSwitcher").classList.contains("hidden")')) {
      await evaluate('document.querySelector("#settings").open = true');
      await click("#changeTopic");
    }
    await click(`input[name=mode][value="${mode}"]`);
    assert.equal(await active(), mode);
    assert.equal(await evaluate('document.querySelector("#topicDialog").open'), false);
  }

  async function configure(count) {
    await evaluate(`document.querySelector("#count").value = "${count}";
      document.querySelector("#count").dispatchEvent(new Event("change"));
      document.querySelector("#autoNext").checked = false;`);
  }

  async function answerCurrent(wrong = false) {
    const info = await evaluate(`(async () => {
      const { MAP_TOPICS, TOPIC_LABELS } = await import("./game.js");
      const label = document.querySelector("#questionTopic").textContent;
      const topic = Object.keys(TOPIC_LABELS).find(key => TOPIC_LABELS[key] === label)
        ?? document.querySelector("input[name=mode]:checked").value;
      const name = document.querySelector("#question strong")?.textContent;
      const options = [...document.querySelectorAll("#options button")];
      if (topic === "photo") {
        const image = document.querySelector("#photoFrame img").src.split("/").at(-1);
        const item = MAP_TOPICS.sight.find(item => item.image === image);
        options.find(button => (button.dataset.code === item.code) !== ${wrong}).click();
        return { topic, name: item.name };
      }
      const pool = MAP_TOPICS[topic === "seat" ? "map" : topic];
      const item = pool.find(item => item.name === name);
      if (topic === "seat") {
        if (document.querySelector(".mapTarget.selected")?.dataset.code !== item.code) throw Error("Seat area is unmarked");
        options.find(button => (button.dataset.code === item.code) !== ${wrong}).click();
      } else {
        const selected = pool.find(candidate => (candidate.code === item.code) !== ${wrong});
        const node = document.querySelector('[data-selectable][data-code="' + selected.code + '"]');
        node.focus({ preventScroll: true });
        return { topic, name, key: true };
      }
      return { topic, name };
    })()`);
    if (info.key) {
      await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter" });
      await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter" });
    }
    assert.match(await read("#feedback"), wrong ? /Deine Antwort:.*Richtige Antwort:/ : /Richtig!/);
    return info;
  }

  await command("Runtime.enable");
  await command("Page.enable");
  await command("Network.enable");
  await command("Emulation.setDeviceMetricsOverride", { width: 1366, height: 900, deviceScaleFactor: 1, mobile: false });
  await navigate(false, app + "#quiz=wbv");
  assert.equal(await active(), "wbv");
  assert.equal(await read("#launchDetails"), "7 Fragen");
  assert.equal(await read("#launchTopicButton"), "Quiz starten");
  assert.equal(await read("#round"), "–");
  await configure(27);
  await evaluate('navigator.clipboard.writeText = async url => { window.copied = url; }');
  await click("#copyQuizLink");
  assert.equal(await evaluate("window.copied"), app + "#quiz=wbv");
  assert.equal(await read("#copyQuizLink"), "Link kopiert!");
  await chooseMode("mix");
  assert.equal(await evaluate("location.hash"), "#quiz=mix");
  await evaluate("history.back()");
  await waitFor('document.querySelector("#launchTopic").textContent.includes("Bodenverbände")');
  assert.equal(await active(), "wbv");
  await evaluate("history.forward()");
  await waitFor('document.querySelector("#launchTopic").textContent === "MV-Mix"');
  await evaluate('location.hash = "quiz=invalid"');
  await waitFor('document.querySelector("#launchTopic").textContent === "Lernen"');
  assert.equal(await evaluate('document.querySelector("#quizLink").hidden'), true);
  await chooseMode("map");
  await chooseMode("learn");
  assert.equal(await evaluate("location.hash"), "");
  await waitFor('navigator.serviceWorker.controller');
  const oldStylesheet = 'getComputedStyle(document.documentElement).getPropertyValue("--old-map-outline").trim() === "1"';
  assert.equal(await evaluate(oldStylesheet), true);
  oldBuild = false;
  await evaluate('navigator.serviceWorker.addEventListener("controllerchange", () => { window.quizWorkerUpdated = true; }, { once: true })');
  await evaluate("navigator.serviceWorker.ready.then(registration => registration.update()).then(() => true)");
  await waitFor("window.quizWorkerUpdated");
  await navigate(true);
  assert.equal(await evaluate(oldStylesheet), false);
  await deviceTheme("light");
  await checkTheme("system", "light");
  const mapFill = 'getComputedStyle(document.querySelector(".layer-map .targetShape")).fill';
  const lightFill = await evaluate(mapFill);
  await deviceTheme("dark");
  await checkTheme("system", "dark");
  assert.notEqual(await evaluate(mapFill), lightFill);
  for (const [key, windowsVirtualKeyCode] of [["Tab", 9], ["ArrowDown", 40]]) {
    for (const type of ["rawKeyDown", "keyUp"]) {
      await command("Input.dispatchKeyEvent", { type, key, windowsVirtualKeyCode });
    }
  }
  assert.equal(await evaluate("document.activeElement.id"), "theme");
  await checkTheme("light", "light");
  await navigate(true);
  await checkTheme("light", "light");
  await chooseTheme("dark");
  await deviceTheme("light");
  await checkTheme("dark", "dark");
  assert.equal(await active(), "learn");
  assert.equal(await evaluate('document.querySelectorAll("[data-selectable]").length'), 113);
  await checkNeighborContext();
  await click('[data-learn-topic="map"]');
  assert.equal(await evaluate('document.querySelector(".layer-map").classList.contains("hidden")'), true);
  await checkNeighborContext();
  await click('[data-learn-topic="map"]');
  await click('[data-learn-topic="wbv"]');
  assert.equal(await evaluate('document.querySelectorAll(".layer-wbv [data-selectable]").length'), 27);
  assert.equal(await evaluate('document.querySelector("[data-learn-topic=map]").checked'), false);
  await evaluate('document.querySelector("#wbv-20").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
  assert.equal(await read("#targetName"), "WBV Müritz");
  assert.equal(await read("#targetDetail"), "Geschäftsstelle: Röbel");
  await waitFor('document.querySelector("#targetMedia img")?.naturalWidth > 0');
  assert.equal(await evaluate(`(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 1060;
    canvas.height = 730;
    const context = canvas.getContext("2d");
    context.drawImage(document.querySelector("#targetMedia img"), 0, 0, 1060, 730);
    const [red, green, blue] = context.getImageData(547, 578, 1, 1).data;
    return red === 9 && green === 89 && blue === 81;
  })()`), true, "WBV Müritz is highlighted in its thumbnail");
  await click('[data-learn-topic="map"]');
  assert.equal(await evaluate('document.querySelector("[data-learn-topic=wbv]").checked'), false);
  await click('[data-learn-topic="city"]');
  assert.equal(await evaluate('document.querySelectorAll("[data-topic=city][data-selectable]").length'), 0);

  await chooseMode("city");
  await checkNeighborContext();
  const marker = await evaluate(`(() => {
    const shape = document.querySelector("#city-rostock");
    shape.closest("svg").scrollIntoView({ block: "center" });
    const { x, y } = new DOMPoint(shape.cx.baseVal.value, shape.cy.baseVal.value).matrixTransform(shape.getScreenCTM());
    return { x, y };
  })()`);
  await command("Input.dispatchMouseEvent", { ...marker, type: "mousePressed", button: "left", clickCount: 1 });
  await command("Input.dispatchMouseEvent", { ...marker, type: "mouseReleased", button: "left", clickCount: 1 });
  assert.equal(await read("#targetName"), "Rostock");
  assert.equal(await evaluate('getComputedStyle(document.querySelector(".mapTarget.selected")).outlineStyle'), "none");

  await chooseMode("mix");
  await configure(8);
  await click("#start");
  const topics = new Set();
  for (let step = 0; step < 8; step++) {
    assert.equal(await evaluate('new Set([...document.querySelectorAll("[data-selectable]")].map(node => node.dataset.topic)).size'), 1);
    const { topic, name } = await answerCurrent(step === 0);
    topics.add(topic);
    assert.equal(await read("#targetName"), name);
    if (step === 0) {
      assert.equal(await evaluate('document.querySelectorAll(".mapTarget.correct, .mapTarget.wrong").length'), 2);
      assert.equal(await evaluate(`(() => {
        const target = document.activeElement;
        const shape = getComputedStyle(target.firstElementChild);
        const focusedWidth = target.matches(".target-line") ? "7px" : "3px";
        return target.matches(".mapTarget:focus-visible")
          && getComputedStyle(target).outlineStyle === "none"
          && shape.filter === "none"
          && shape.strokeWidth === focusedWidth;
      })()`), true);
      await click('[data-compare="selected"]');
      assert.notEqual(await read("#targetName"), name);
      await click('[data-compare="correct"]');
      assert.equal(await read("#targetName"), name);
    }
    assert.equal(await evaluate('localStorage.getItem("mvQuizHighscores")'), null);
    await click("#next");
  }
  assert.equal(topics.size, 8);
  assert.equal(await read("#finalScore"), "7");
  assert.match(await read("#highscoreResult"), /7\/8/);
  await click("#retryMistakes");
  await answerCurrent();
  await click("#next");
  assert.match(await read("#reviewSuccess"), /Alle Fehler geschafft/);

  await chooseMode("seat");
  await configure(3);
  await click("#start");
  assert.equal(await evaluate('new Set([...document.querySelectorAll("#options button")].map(button => button.textContent)).size'), 4);
  await evaluate('document.querySelector("#autoNext").checked = true');
  await answerCurrent();
  await waitFor('!document.querySelector("#targetMedia").disabled');
  await click("#targetMedia");
  await delay(1750);
  assert.ok(await evaluate('document.querySelector("#imageDialog").open'));
  await click("#imageDialog button");
  await waitFor('document.querySelector("#targetInfo").classList.contains("hidden")');
  assert.match(await read("#targetDetail"), /^Verwaltungssitz:/);

  await waitFor('navigator.serviceWorker.controller && document.querySelector("#offlineStatus").textContent === "Offline verfügbar"');
  await command("Network.setBypassServiceWorker", { bypass: true });
  await command("Network.setCacheDisabled", { cacheDisabled: true });
  blockPhotos = true;
  await chooseMode("sight");
  await evaluate('document.querySelector("#sight-doberaner-muenster").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
  await waitFor('document.querySelector("#targetMedia").hidden && document.querySelector("#targetFact").checkVisibility()');
  assert.equal(await read("#targetName"), "Doberaner Münster");
  await chooseMode("photo");
  await configure(3);
  await click("#start");
  await waitFor('!document.querySelector("#retryPhoto").hidden');
  assert.equal(await evaluate('document.querySelector(".mapWrap").classList.contains("hidden")'), true);
  assert.equal(await evaluate('[...document.querySelectorAll("#options button")].every(button => button.disabled)'), true);
  assert.equal(await read("#score"), "0");
  blockPhotos = false;
  await click("#retryPhoto");
  await waitFor('document.querySelector("#photoFrame img").naturalWidth > 0 && !document.querySelector("#options button").disabled');
  await answerCurrent(true);
  assert.equal(await evaluate('document.querySelector(".mapWrap").classList.contains("hidden")'), false);
  assert.equal(await evaluate('document.querySelector(".mapTarget.correct").dataset.topic'), "sight");
  await click("#mapZoomReset");
  await checkNeighborContext();
  await command("Network.setCacheDisabled", { cacheDisabled: false });
  await command("Network.setBypassServiceWorker", { bypass: false });

  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await command("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 2 });
  await navigate(true);
  assert.equal(await active(), "photo");
  await chooseMode("learn");
  await checkNeighborContext();
  assert.equal(await evaluate('document.querySelector("[data-learn-topic=city]").checked'), false);
  assert.match(await read("#mode-correction-best"), /2 offene/);

  const phoneSizes = [[320, 568], [360, 800], [430, 932], [390, 844]];
  const mapSize = () => evaluate(`(() => {
    const rect = document.querySelector("#mvMap").getBoundingClientRect();
    return { width: rect.width, height: rect.height, bottom: rect.bottom };
  })()`);
  const zoomInThreeSteps = () => evaluate('for (let i = 0; i < 3; i++) document.querySelector("#mapZoomIn").click()');
  const mapCenter = () => evaluate(`(() => {
    const map = document.querySelector("#mvMap");
    map.scrollIntoView({ block: "center", behavior: "instant" });
    const box = map.getBoundingClientRect();
    return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
  })()`);
  const touchMap = (center, type, distances, offset = 0) => command("Input.dispatchTouchEvent", {
    type, touchPoints: distances.map((distance, id) => ({ id, x: center.x + distance + offset, y: center.y })),
  });

  await mapCenter();
  await zoomInThreeSteps();
  assert.ok(await evaluate(`(() => {
    const launchBar = document.querySelector("#topicLaunch").getBoundingClientRect();
    const toolbar = document.querySelector(".mapToolbar").getBoundingClientRect();
    return launchBar.height > 0 && toolbar.top >= launchBar.bottom;
  })()`), "The sticky launch bar leaves the learning toolbar accessible");
  await evaluate('document.querySelector("#sight-doberaner-muenster").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
  await waitFor('document.querySelector("#targetMedia .targetPhoto")?.checkVisibility()');
  await delay(500);
  assert.ok(await evaluate(`(() => {
    const pinned = document.querySelector("#topicLaunch").getBoundingClientRect();
    const map = document.querySelector("#mvMap").getBoundingClientRect();
    const card = document.querySelector("#targetInfo").getBoundingClientRect();
    return card.bottom <= innerHeight && Math.min(map.bottom, innerHeight) - Math.max(map.top, pinned.bottom) >= innerHeight * 0.6 - 1;
  })()`), "Doberaner Münster and the sticky launch bar leave 60% of the screen for the map");
  await click("#closeTargetInfo");
  await click("#mapZoomReset");
  await click("#launchTopicButton");
  for (const [width, height] of phoneSizes) {
    await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await waitFor(`innerWidth === ${width} && innerHeight === ${height}`);
    await evaluate("new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))");
    await mapCenter();
    const full = await mapSize();
    assert.ok(full.width >= width - 32 && full.height >= height * 0.6 - 1, JSON.stringify({ width, height, full }));
    await zoomInThreeSteps();
    const zoomed = await mapSize();
    assert.ok(zoomed.height >= full.height && zoomed.bottom <= height + 1);
    assert.ok(await evaluate('document.querySelector(".mapToolbar").getBoundingClientRect().top >= 0 && document.documentElement.scrollWidth <= innerWidth'));
    await click("#mapZoomReset");
    assert.equal((await mapSize()).height, full.height);
    assert.equal(await read("#mapZoomPercentage"), "100 %");
  }
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 650, deviceScaleFactor: 1, mobile: true });
  await waitFor("innerHeight === 650");
  await waitFor('Math.abs(document.querySelector("#mvMap").getBoundingClientRect().height - 390) < 1');
  const learningCenter = await mapCenter();
  const learningOverviewHeight = (await mapSize()).height;
  await touchMap(learningCenter, "touchStart", [-25, 25]);
  await touchMap(learningCenter, "touchMove", [-45, 45]);
  await waitFor('parseInt(document.querySelector("#mapZoomPercentage").textContent, 10) >= 175');
  await touchMap(learningCenter, "touchEnd", []);
  assert.ok((await mapSize()).height >= learningOverviewHeight);
  await evaluate('document.querySelector("#map-landkreis-rostock").dispatchEvent(new MouseEvent("click", { bubbles: true }))');
  await waitFor(`(() => {
    const map = document.querySelector("#mvMap").getBoundingClientRect();
    const card = document.querySelector("#targetInfo").getBoundingClientRect();
    const pinned = document.querySelector("#topicLaunch").getBoundingClientRect().bottom;
    return document.querySelector("#targetMedia img")?.checkVisibility() && card.top < innerHeight
      && Math.min(map.bottom, innerHeight) - Math.max(map.top, pinned) >= innerHeight * 0.6 - 1;
  })()`);
  const learningView = await evaluate('document.querySelector("#mvMap").getAttribute("viewBox")');
  await delay(500);
  assert.equal(await evaluate('document.querySelector("#targetMedia").offsetWidth'), 72);
  await evaluate('document.querySelector("#targetMedia").focus({preventScroll: true})');
  await click("#targetMedia");
  await waitFor('document.querySelector("#imageDialog:modal img")?.offsetWidth >= innerWidth - 1');
  await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await waitFor('!document.querySelector("#imageDialog").open && document.activeElement.id === "targetMedia"');
  await click("#targetMedia");
  await click("#imageDialog");
  await waitFor('!document.querySelector("#imageDialog").open');
  const swipeStart = { x: learningCenter.x, y: 110 };
  await touchMap(swipeStart, "touchStart", [0]);
  for (const dy of [30, 80, 140, 200]) {
    await touchMap({ ...swipeStart, y: swipeStart.y + dy }, "touchMove", [0]);
  }
  await touchMap(swipeStart, "touchEnd", []);
  await waitFor('document.querySelector("#mvMap").getBoundingClientRect().top >= 0');
  assert.equal(await evaluate('document.querySelector("#mvMap").getAttribute("viewBox")'), learningView);

  await click("#closeTargetInfo");
  await evaluate('for (let i = 0; i < 4; i++) document.querySelector("#mapZoomIn").click()');
  const panStart = await mapCenter();
  const north = () => evaluate('document.querySelector("#mvMap").viewBox.baseVal.y');
  const beforePan = await north();
  await touchMap(panStart, "touchStart", [0]);
  await touchMap({ ...panStart, y: panStart.y + 48 }, "touchMove", [0]);
  await touchMap(panStart, "touchEnd", []);
  assert.ok(await north() < beforePan, "A downward drag pans north when the map has room to move");
  await click("#mapZoomReset");
  await checkNeighborContext();
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });

  await chooseMode("correction");
  assert.equal(await evaluate("location.hash"), "");
  assert.equal(await evaluate('document.querySelector("#quizLink").hidden'), true);
  await click("#start");
  await evaluate('document.querySelector("#autoNext").checked = false');
  for (let index = 0; index < 2; index++) {
    await waitFor('!document.querySelector("#photoFrame img") || document.querySelector("#photoFrame img").naturalWidth > 0');
    await answerCurrent();
    await click("#next");
  }
  assert.match(await read("#correctionSummary"), /1 Frage korrigiert/);
  assert.match(await read("#correctionSummary"), /1 offene Frage verbleibt/);
  await click("#newRound");
  await waitFor('document.querySelector("#photoFrame img")?.naturalWidth > 0');
  await answerCurrent();
  await click("#next");
  assert.match(await read("#correctionSummary"), /Alle gespeicherten Fehler korrigiert/);
  assert.equal(await evaluate('document.documentElement.scrollWidth <= innerWidth'), true);

  await chooseMode("island");
  await configure(3);
  await click("#start");
  await delay(500);
  for (const [width, height] of phoneSizes) {
    await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: true });
    await delay(150);
    const full = await mapSize();
    assert.ok(full.width >= width - 32 && full.height >= height * 0.6 - 1, JSON.stringify({ width, height, full }));
    assert.ok(await evaluate('document.querySelector(".questionBar #restart").checkVisibility() && document.documentElement.scrollWidth <= innerWidth'));
    await zoomInThreeSteps();
    await delay(100);
    const zoomed = await mapSize();
    assert.ok(zoomed.bottom <= height + 1);
    assert.ok(zoomed.height >= full.height);
    await evaluate('document.querySelector("footer .mapHelp summary").click()');
    assert.equal((await mapSize()).height, zoomed.height);
    assert.equal(await read("#mapZoomPercentage"), "195 %");
    await click("footer .mapHelp summary");
    await evaluate('for (let i = 0; i < 4; i++) document.querySelector("#mapZoomIn").click()');
    const maximum = await mapSize();
    assert.ok(maximum.bottom <= height + 1 && maximum.height >= zoomed.height);
    await click("#mapZoomReset");
    assert.equal((await mapSize()).height, full.height);
  }
  await click("#mapZoomIn");
  await command("Emulation.setDeviceMetricsOverride", { width: 844, height: 390, deviceScaleFactor: 1, mobile: true });
  await waitFor('document.querySelector("#quizControls #restart")?.checkVisibility()');
  assert.equal(await read("#mapZoomPercentage"), "125 %");
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await waitFor('document.querySelector(".questionBar #restart")?.checkVisibility()');
  await click("#mapZoomReset");
  await checkNeighborContext();
  const center = await mapCenter();
  const touch = (type, distances, offset) => touchMap(center, type, distances, offset);
  const mapZoom = async () => parseInt(await read("#mapZoomPercentage"), 10);
  const fullHeight = (await mapSize()).height;
  await touch("touchStart", [-25, 25]);
  const pinch = async (distance) => {
    await touch("touchMove", [-distance, distance]);
    const zoom = Math.min(400, distance * 4);
    await waitFor(`Math.abs(parseInt(document.querySelector("#mapZoomPercentage").textContent, 10) - ${zoom}) <= 1`);
    return (await mapSize()).height;
  };
  const growingHeight = await pinch(35);
  assert.ok(growingHeight >= fullHeight);
  // Mobile browser chrome can change the viewport height while the fingers are down.
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 864, deviceScaleFactor: 1, mobile: true });
  const heights = [];
  for (const distance of [45, 55, 65, 75, 85, 95, 105]) heights.push(await pinch(distance));
  assert.ok(heights.every((height, index) => height >= (heights[index - 1] ?? growingHeight)));
  assert.ok(heights.at(-1) > growingHeight && heights.at(-1) === heights.at(-2));
  assert.equal(await mapZoom(), 400);
  for (const distance of [95, 85, 75, 65, 55, 45]) await pinch(distance);
  assert.ok((await mapSize()).height < heights.at(-1));
  await touch("touchEnd", []);
  await command("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
  await waitFor("innerHeight === 844");
  assert.equal(await mapZoom(), 180);

  // Dispatch a partial lift explicitly. CDP's touchEnd lifts all active fingers.
  const continuedPan = await evaluate(`(async () => {
    const map = document.querySelector("#mvMap");
    const box = map.getBoundingClientRect();
    const center = box.left + box.width / 2;
    const y = box.top + box.height / 2;
    const first = x => new Touch({ target: map, identifier: 0, clientX: x, clientY: y });
    const second = x => new Touch({ target: map, identifier: 1, clientX: x, clientY: y });
    const dispatch = (type, touches, changedTouches = touches) => map.dispatchEvent(
      new TouchEvent(type, { touches, targetTouches: touches, changedTouches, bubbles: true, cancelable: true })
    );
    dispatch("touchstart", [first(center - 25), second(center + 25)]);
    dispatch("touchmove", [first(center - 30), second(center + 30)]);
    dispatch("touchend", [first(center - 30)], [second(center + 30)]);
    const beforePan = map.getAttribute("viewBox");
    dispatch("touchmove", [first(center + 8)]);
    await new Promise(resolve => requestAnimationFrame(resolve));
    const afterPan = map.getAttribute("viewBox");
    dispatch("touchend", [], [first(center + 8)]);
    return beforePan !== afterPan;
  })()`);
  assert.ok(continuedPan);
  assert.equal(await mapZoom(), 216);
  assert.equal(await read("#score"), "0");
  const oldView = await evaluate('document.querySelector("#mvMap").getAttribute("viewBox")');
  const question = await read("#question");
  await checkTheme("dark", "dark");
  await chooseTheme("system");
  await checkTheme("system", "light");
  assert.equal(await read("#question"), question);
  assert.equal(await evaluate('document.querySelector("#mvMap").getAttribute("viewBox")'), oldView);
  await touch("touchStart", [0]);
  await touch("touchMove", [0], 38);
  await touch("touchEnd", []);
  assert.notEqual(await evaluate('document.querySelector("#mvMap").getAttribute("viewBox")'), oldView);
  assert.equal(await read("#score"), "0");
  await click("#mapZoomReset");
  await checkNeighborContext();
  await answerCurrent();

  await chooseTheme("dark");
  serving = false;
  await navigate(true);
  await checkTheme("dark", "dark");
  assert.equal(await evaluate('document.querySelector(".brand img").naturalWidth'), 192);
  assert.deepEqual(await evaluate(`(async () => {
    const url = document.querySelector('link[rel="manifest"]').href;
    const manifest = await (await fetch(url)).json();
    return Promise.all(manifest.icons.map(async icon => {
      const image = new Image();
      image.src = new URL(icon.src, url);
      await image.decode();
      return [image.naturalWidth, image.naturalHeight];
    }));
  })()`), [[192, 192], [512, 512]]);
  assert.equal(await active(), "island");
  assert.equal(await read("#launchDetails"), "7 Fragen");
  await checkNeighborContext();
  assert.equal(await evaluate('JSON.parse(localStorage.mvQuizHighscores).records["mix:8"]'), 7);
  await chooseMode("wbv");
  await evaluate('navigator.clipboard.writeText = async () => { throw new Error("Blocked"); }');
  await click("#copyQuizLink");
  assert.equal(await evaluate('document.querySelector("#manualQuizLink").value'), app + "#quiz=wbv");
  assert.equal(await evaluate('document.querySelector("#manualQuizLink").checkVisibility()'), true);
  assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
  await configure(27);
  await click("#start");
  assert.equal(await evaluate('document.querySelector(".layer-map").classList.contains("hidden")'), true);
  const associations = new Set();
  for (let step = 0; step < 27; step++) {
    associations.add((await answerCurrent()).name);
    assert.equal(await evaluate("document.documentElement.scrollWidth <= innerWidth"), true);
    await click("#next");
  }
  assert.equal(associations.size, 27);
  assert.equal(await read("#finalScore"), "27");
  await chooseMode("photo");
  await click("#start");
  await waitFor('document.querySelector("#photoFrame img")?.naturalWidth > 0');
  await answerCurrent();
  assert.equal(await read("#score"), "1");
  await chooseTheme("light");
  await checkTheme("light", "light");
  assert.equal(await read("#score"), "1");
  await command("Page.addScriptToEvaluateOnNewDocument", {
    source: 'Object.defineProperty(window, "localStorage", { get() { throw new Error("Storage blocked"); } });',
  });
  await navigate(true);
  await checkTheme("system", "light");
  await chooseTheme("dark");
  await checkTheme("dark", "dark");
  assert.deepEqual(exceptions, []);
  console.log("Chromium smoke tests passed on desktop and mobile, including static subpath and offline play.");
} finally {
  socket?.close();
  const exited = new Promise(resolve => browser.once("close", resolve));
  browser.kill();
  await Promise.race([exited, delay(3000, undefined, { ref: false })]);
  await new Promise(resolve => server.close(resolve));
  await rm(profile, { recursive: true, force: true });
}
