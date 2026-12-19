import { createEvents } from "./events.js";
import {
  MAP_TOPICS, answer, createCorrectionGame, createGame, createRetryGame, currentQuestion,
  getMistakeReview, makeSeatOptions, makePhotoOptions, nextQuestion, questionTopic, resolveQuestion,
} from "./game.js";
import { createHighscores } from "./highscores.js";
import { createMistakes } from "./mistakes.js";
import { createLayout } from "./layout.js";
import { createInfoCards } from "./info-cards.js";
import { createMapView } from "./map-view.js";
import { createQuizView } from "./quiz-view.js";
import { createSettingsView } from "./settings-view.js";

export function createQuizController() {
  const events = createEvents();
  const elements = {
    autoNext: document.querySelector("#autoNext"),
    correctionActions: document.querySelector("#correctionActions"),
    count: document.querySelector("#count"),
    launchTopicButton: document.querySelector("#launchTopicButton"),
    mapHost: document.querySelector("#mapHost"),
    newRound: document.querySelector("#newRound"),
    next: document.querySelector("#next"),
    options: document.querySelector("#options"),
    question: document.querySelector("#question"),
    resetRecordsStatus: document.querySelector("#resetRecordsStatus"),
    restart: document.querySelector("#restart"),
    result: document.querySelector("#result"),
    resultTitle: document.querySelector("#resultTitle"),
    retryMistakes: document.querySelector("#retryMistakes"),
    settings: document.querySelector("#settings"),
    start: document.querySelector("#start"),
    topicDialog: document.querySelector("#topicDialog"),
  };
  const highscores = createHighscores();
  const mistakes = createMistakes();

  const layout = createLayout(() => ({ game, topic: activeTopic() }));
  const { revealQuestionMap } = layout;
  const info = createInfoCards({ revealInfo: layout.revealInfo, pauseAdvance, resumeAdvance });
  const settings = createSettingsView({ ...layout, getState: snapshot, highscores, onResetRecords(all, target) {
    const success = all ? highscores.resetAll() : highscores.resetRecord(target.mode, target.count);
    if (success) {
      if (game?.finished && (all || (game.mode === target.mode && game.questions.length === target.count))) roundRecord = null;
      render();
    }
    return success;
  } });
  const { modeInputs, learnTopics, updateCountOptions, compactTopicSelection } = settings;
  const map = createMapView({ getState: snapshot, onSelect: chooseTarget, onReady: render });
  const view = createQuizView({ highscores, mistakes });
  const { setFeedback } = view;

  function snapshot() {
    return { game, topic: activeTopic(), selectedMode, roundRecord, mixCount, photoCount, otherCount, learnTopics, mapReady: map.ready };
  }

  function render() {
    const requestedCount = selectedMode === "mix" ? mixCount : selectedMode === "photo" ? photoCount : otherCount;
    updateCountOptions(selectedMode, requestedCount);
    const state = snapshot();
    map.updateMapMode(state);
    map.resetMap();
    view.render(state);
    if (!game || game.finished) return;
    const topic = state.topic;
    const target = currentQuestion(game);
    if (topic === "seat") {
      map.highlight(target.code, "selected");
      return;
    }
    if (game.answered) {
      map.highlight(target.code, "correct");
      if (game.selectedCode !== target.code) map.highlight(game.selectedCode, "wrong");
    }
  }

  const quizLink = document.querySelector("#quizLink");
  const copyButton = document.querySelector("#copyQuizLink");
  const manualLink = document.querySelector("#manualQuizLink");
  let copyTimer;
  function quizHash(mode) {
    return mode === "learn" || mode === "correction" ? "" : `#quiz=${mode}`;
  }

  function linkedMode() {
    return modeInputs.find(input => location.hash && quizHash(input.value) === location.hash)?.value ?? "learn";
  }

  function clearCopyFeedback() {
    window.clearTimeout(copyTimer);
    copyButton.textContent = "Link kopieren";
    manualLink.hidden = true;
    manualLink.value = "";
  }

  events.on(copyButton, "click", async () => {
    const hash = quizHash(selectedMode);
    if (!hash) return;
    const url = new URL(location.pathname, location.href);
    url.hash = hash;
    clearCopyFeedback();
    try {
      await navigator.clipboard.writeText(url.href);
      if (hash !== quizHash(selectedMode)) return;
      copyButton.textContent = "Link kopiert!";
      copyTimer = window.setTimeout(clearCopyFeedback, 2000);
    } catch {
      if (hash !== quizHash(selectedMode)) return;
      manualLink.value = url.href;
      manualLink.hidden = false;
      manualLink.select();
    }
  });

  let selectedMode = linkedMode();
  let roundRecord = null;
  let game = null;
  let practiceSource = null;

  let advanceTimer = null;
  let advanceDeadline = 0;
  let remainingDelay = null;
  let mixCount = 10;
  let photoCount = 10;
  let otherCount = 7;

  function activeTopic() {
    if (!["mix", "correction"].includes(selectedMode)) return selectedMode;
    return questionTopic(game, game ? currentQuestion(game) ?? game.questions.at(-1) : null) ?? "map";
  }

  function compareAnswer(selected) {
    if (!game?.answered || game.finished) return;
    const topic = activeTopic() === "photo" ? "sight" : activeTopic();
    const target = selected ? MAP_TOPICS[topic].find(item => item.code === game.selectedCode) : currentQuestion(game);
    info.show(topic, target);
    map.reveal(target.code);
  }

  function scheduleAdvance(delay) {
    advanceDeadline = performance.now() + delay;
    advanceTimer = window.setTimeout(advance, delay);
  }

  function pauseAdvance() {
    if (advanceTimer === null) return;
    window.clearTimeout(advanceTimer);
    advanceTimer = null;
    remainingDelay = Math.max(0, advanceDeadline - performance.now());
  }

  function resumeAdvance() {
    if (remainingDelay !== null) scheduleAdvance(remainingDelay);
    remainingDelay = null;
  }

  function cancelAdvance() {
    remainingDelay = null;
    window.clearTimeout(advanceTimer);
    advanceTimer = null;
  }

  function resetMode() {
    modeInputs.find(input => input.value === selectedMode).checked = true;
    clearCopyFeedback();
    quizLink.hidden = !quizHash(selectedMode);
    elements.resetRecordsStatus.textContent = "";
    info.hide();
    map.resetZoom();
    cancelAdvance();
    game = null;
    practiceSource = null;
    roundRecord = null;
    elements.result.classList.add("hidden");
    elements.settings.open = true;
    setFeedback("");
    render();
  }

  function startGame(practiceGame = null) {
    elements.resetRecordsStatus.textContent = "";
    if (!map.ready || (selectedMode === "correction" && !mistakes.count)) return;
    info.hide();
    cancelAdvance();
    const candidate = selectedMode === "correction" ? createCorrectionGame(mistakes.selectQuestions())
      : practiceGame ?? createGame(selectedMode, Number(elements.count.value));
    game = candidate;
    if (!practiceGame) practiceSource = null;
    roundRecord = null;
    compactTopicSelection();
    elements.settings.open = window.matchMedia("(min-width: 1100px)").matches;
    map.resetZoom();
    if (activeTopic() === "seat") makeSeatOptions(game);
    if (activeTopic() === "photo") makePhotoOptions(game);
    setFeedback("");
    render();
    elements.question.focus({ preventScroll: true });
    if (window.matchMedia("(min-width: 1100px)").matches) elements.question.scrollIntoView({ block: "nearest" });
    revealQuestionMap();
  }

  function advance() {
    if (!game?.answered || game.finished) return;
    info.hide();
    cancelAdvance();
    const previousTopic = activeTopic();
    nextQuestion(game);
    if (!game.finished && ["mix", "correction"].includes(game.mode) && activeTopic() !== previousTopic) map.resetZoom();
    if (game.finished) roundRecord = game.isPractice ? null : highscores.recordCompletedRound(game);
    if (!game.finished && activeTopic() === "seat") makeSeatOptions(game);
    if (!game.finished && activeTopic() === "photo") makePhotoOptions(game);
    setFeedback("");
    render();
    if (game.finished) elements.resultTitle.focus();
    else {
      elements.question.focus({ preventScroll: true });
      revealQuestionMap();
    }
  }

  function submit(code) {
    if (!game || (activeTopic() === "photo" && !view.photoReady())) return;
    const correct = answer(game, code);
    if (correct === null) return;
    const progress = mistakes.recordAnswer(game);
    game.correctionMessage = progress ? progress.cleared ? "Fehler korrigiert!"
      : correct ? "1 von 2 richtig" : "Noch einmal üben · 0 von 2 richtig" : "";
    if (progress?.cleared) game.clearedCount = (game.clearedCount ?? 0) + 1;
    const topic = activeTopic();
    const target = currentQuestion(game);
    const selected = (["seat", "photo"].includes(topic) ? game.options : MAP_TOPICS[topic]).find(item => item.code === code);
    setFeedback(correct ? "✓ Richtig!" : `Deine Antwort: ${topic === "seat" ? selected.seat : selected.name}. Richtige Antwort: ${topic === "seat" ? target.seat : target.name}.`, correct ? "good" : "bad");
    render();
    info.show(topic, target);
    if (!correct || topic === "photo") map.reveal(target.code);
    if (correct && elements.autoNext.checked) {
      scheduleAdvance(["photo", "sight", "nature", "lake", "island"].includes(topic) ? 5000 : 1600);
    }
  }

  events.on(elements.correctionActions, "click", event => {
    const button = event.target.closest("button[data-compare]");
    if (button) compareAnswer(button.dataset.compare === "selected");
  });

  events.on(elements.launchTopicButton, "click", () => {
    if (selectedMode !== "learn") {
      startGame();
      return;
    }
    compactTopicSelection();
    elements.settings.open = window.matchMedia("(min-width: 1100px)").matches;
    elements.question.focus();
    elements.question.scrollIntoView({ block: "nearest" });
  });

  events.on(window, "hashchange", () => {
    selectedMode = linkedMode();
    resetMode();
    if (elements.topicDialog.open) elements.topicDialog.close();
  });

  for (const input of modeInputs) {
    events.on(input, "click", () => {
      if (elements.topicDialog.open && selectedMode === input.value) elements.topicDialog.close();
    });
    events.on(input, "change", () => {
      if (!input.checked || selectedMode === input.value) return;
      selectedMode = input.value;
      const hash = quizHash(selectedMode);
      if (hash !== location.hash) history.pushState(null, "", location.pathname + location.search + hash);
      resetMode();
      if (elements.topicDialog.open) elements.topicDialog.close();
    });
  }
  for (const checkbox of Object.values(learnTopics)) events.on(checkbox, "change", () => {
    if (checkbox.checked && checkbox === learnTopics.wbv) learnTopics.map.checked = false;
    if (checkbox.checked && checkbox === learnTopics.map) learnTopics.wbv.checked = false;
    info.hide();
    settings.saveLearnTopics();
    render();
  });
  events.on(elements.count, "change", () => {
    if (selectedMode === "mix") mixCount = Number(elements.count.value);
    else if (selectedMode === "photo") photoCount = Number(elements.count.value);
    else otherCount = Number(elements.count.value);
    elements.resetRecordsStatus.textContent = "";
    if (!game || game.finished) render();
  });
  events.on(elements.start, "click", () => startGame());
  events.on(elements.newRound, "click", () => startGame());
  events.on(elements.restart, "click", () => {
    startGame(selectedMode !== "correction" && game?.isPractice ? createRetryGame(practiceSource) : null);
  });
  events.on(elements.retryMistakes, "click", () => {
    if (!game?.finished || !getMistakeReview(game).length) return;
    practiceSource = game;
    startGame(createRetryGame(practiceSource));
  });
  events.on(elements.next, "click", advance);
  events.on(elements.autoNext, "change", () => {
    if (!elements.autoNext.checked) cancelAdvance();
  });
  events.on(elements.options, "click", event => {
    const button = event.target.closest("button[data-code]");
    if (button && ["seat", "photo"].includes(activeTopic())) submit(button.dataset.code);
  });

  function chooseTarget({ topic, code }) {
    const active = activeTopic();
    const canExplore = !game || game.finished || game.answered;
    const visibleTopic = active === "photo" && canExplore ? "sight" : active;
    if (topic !== visibleTopic && !(active === "learn" && learnTopics[topic].checked)) return;
    const target = resolveQuestion(topic, code);
    if (!target) return;
    if (canExplore) {
      if (!game || game.finished) {
        map.resetMap();
        map.highlight(code, "selected");
      }
      info.show(topic, target);
    } else {
      submit(code);
    }
  }

  resetMode();
  map.loadMap();
  return { startGame, advance, submit, destroy() { events.destroy(); clearCopyFeedback(); cancelAdvance(); layout.destroy(); map.destroy(); info.destroy(); settings.destroy(); view.destroy(); } };

}
