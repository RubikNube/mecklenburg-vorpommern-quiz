import { createPhotoQuestion } from "./photo-question.js";
import { TOPIC_LABELS, currentQuestion, getMistakeReview, getAllowedQuestionCounts } from "./game.js";
import { highscoreMessage } from "./highscores.js";
export function createQuizView({ highscores, mistakes }) {
  const elements = {
    autoLabel: document.querySelector("#autoLabel"),
    correctionActions: document.querySelector("#correctionActions"),
    correctionProgress: document.querySelector("#correctionProgress"),
    correctionSummary: document.querySelector("#correctionSummary"),
    count: document.querySelector("#count"),
    countLabel: document.querySelector("#countLabel"),
    currentTopic: document.querySelector("#currentTopic"),
    feedback: document.querySelector("#feedback"),
    finalScore: document.querySelector("#finalScore"),
    finalTotal: document.querySelector("#finalTotal"),
    highscoreResult: document.querySelector("#highscoreResult"),
    highscoreStorage: document.querySelector("#highscoreStorage"),
    highscores: document.querySelector("#highscores"),
    launchDetails: document.querySelector("#launchDetails"),
    launchTopic: document.querySelector("#launchTopic"),
    launchTopicButton: document.querySelector("#launchTopicButton"),
    learnTopics: document.querySelector("#learnTopics"),
    mistakeHelp: document.querySelector("#mistakeHelp"),
    mistakeReview: document.querySelector("#mistakeReview"),
    mistakeStorage: document.querySelector("#mistakeStorage"),
    modeCards: document.querySelector("#modeCards"),
    newRound: document.querySelector("#newRound"),
    next: document.querySelector("#next"),
    options: document.querySelector("#options"),
    personalBest: document.querySelector("#personalBest"),
    practiceLabel: document.querySelector("#practiceLabel"),
    progress: document.querySelector("#quizProgress"),
    progressLabel: document.querySelector("#progressLabel"),
    question: document.querySelector("#question"),
    questionTopic: document.querySelector("#questionTopic"),
    quizControls: document.querySelector("#quizControls"),
    resetRecords: document.querySelector("#resetRecords"),
    resetRecordsHint: document.querySelector("#resetRecordsHint"),
    restart: document.querySelector("#restart"),
    result: document.querySelector("#result"),
    resultTitle: document.querySelector("#resultTitle"),
    retryMistakes: document.querySelector("#retryMistakes"),
    reviewSuccess: document.querySelector("#reviewSuccess"),
    reviewTitle: document.querySelector("#reviewTitle"),
    round: document.querySelector("#round"),
    score: document.querySelector("#score"),
    settings: document.querySelector("#settings"),
    start: document.querySelector("#start"),
    stats: document.querySelector("#stats"),
    totalRounds: document.querySelector("#totalRounds"),
  };
  const photo = createPhotoQuestion();
  const phone = window.matchMedia("(max-width: 600px)");
  const questionBar = elements.question.closest(".questionBar");
  const actions = elements.restart.parentElement;
  function placeRestart() {
    const compact = phone.matches && document.body.classList.contains("mapQuestion");
    if (compact && elements.restart.parentElement !== questionBar) questionBar.prepend(elements.restart);
    if (!compact && elements.restart.parentElement !== actions) actions.append(elements.restart);
  }
  phone.addEventListener("change", placeRestart);
  function setFeedback(message, tone = "") {
    elements.feedback.textContent = message;
    elements.feedback.className = `feedback ${tone}`;
  }

  function renderOptions(game, mode) {
    elements.options.replaceChildren();
    if (!game || !["seat", "photo"].includes(mode) || game.finished) {
      elements.options.classList.add("hidden");
      return;
    }
    const target = currentQuestion(game);
    for (const region of game.options) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "option";
      button.dataset.code = region.code;
      button.textContent = mode === "photo" ? region.name : region.seat;
      if (mode === "photo") button.disabled = !photo.ready;
      if (game.answered) {
        button.disabled = true;
        if (region.code === target.code) button.classList.add("correct");
        if (region.code === game.selectedCode && region.code !== target.code) button.classList.add("wrong");
      }
      elements.options.append(button);
    }
    elements.options.classList.remove("hidden");
  }

  function renderReview(game) {
    const mistakes = getMistakeReview(game);
    elements.resultTitle.textContent = game.isPractice ? "Übungsrunde beendet" : "Quiz beendet";
    elements.mistakeReview.replaceChildren();
    for (const mistake of mistakes) {
      const item = document.createElement("li");
      const question = document.createElement("strong");
      question.textContent = mistake.question;
      const selected = document.createElement("p");
      selected.textContent = `Deine Antwort: ${mistake.selectedAnswer}`;
      const correct = document.createElement("p");
      correct.className = "reviewCorrect";
      correct.textContent = `Richtige Antwort: ${mistake.correctAnswer}`;
      item.append(question, selected, correct);
      elements.mistakeReview.append(item);
    }
    elements.reviewTitle.classList.toggle("hidden", !mistakes.length);
    elements.mistakeReview.classList.toggle("hidden", !mistakes.length);
    elements.retryMistakes.classList.toggle("hidden", !mistakes.length || game.mode === "correction");
    elements.retryMistakes.textContent = `Fehler wiederholen (${mistakes.length})`;
    elements.reviewSuccess.classList.toggle("hidden", Boolean(mistakes.length));
    elements.reviewSuccess.textContent = game.mode === "correction" ? "In dieser Runde alles richtig!" : game.isPractice ? "Alle Fehler geschafft!" : "Alles richtig!";
  }

  function render({ game, topic: mode, selectedMode, roundRecord, mixCount, photoCount, otherCount, learnTopics, mapReady }) {
    photo.render(game, mode);
    const isPhoto = mode === "photo";
    document.body.classList.toggle("photoMode", isPhoto);
    document.querySelector(".mapWrap").classList.toggle("hidden", isPhoto && (!game || (!game.finished && !game.answered)));
    document.querySelector("#infoPanel").classList.toggle("hidden", isPhoto && (!game || (!game.finished && !game.answered)));
    const isLearn = mode === "learn";
    document.body.classList.toggle("learnMode", isLearn);
    const isCorrection = selectedMode === "correction";
    elements.currentTopic.textContent = document.querySelector(`#mode-${selectedMode}-title`).textContent;
    elements.launchTopic.textContent = elements.currentTopic.textContent;
    const openQuestions = `${mistakes.count} offene ${mistakes.count === 1 ? "Frage" : "Fragen"}`;
    elements.launchDetails.textContent = isCorrection ? `${openQuestions} · Ohne Rekordwertung` : isLearn ? "Ohne Wertung" : `${elements.count.value} Fragen`;
    document.querySelector("#mode-correction-best").textContent = openQuestions;
    elements.mistakeHelp.classList.toggle("hidden", !isCorrection);
    elements.mistakeStorage.textContent = mistakes.persistent
      ? "Das Quiz speichert deine Fehler nur in diesem Browser."
      : "Das Quiz speichert deine Fehler und Korrekturen nur für diese Sitzung.";
    elements.launchTopicButton.disabled = !mapReady || (isCorrection && !mistakes.count);
    elements.start.disabled = elements.launchTopicButton.disabled;
    elements.newRound.disabled = isCorrection && !mistakes.count;
    elements.restart.disabled = isCorrection && !mistakes.count;
    elements.launchTopicButton.textContent = isCorrection ? "Fehler korrigieren" : isLearn ? "Karte erkunden" : "Quiz starten";
    elements.newRound.textContent = isCorrection ? "Neue Übungsrunde" : "Neue Runde";
    elements.correctionProgress.textContent = game?.answered ? game.correctionMessage ?? "" : "";
    const cleared = game?.clearedCount ?? 0;
    const remaining = mistakes.count ? `${openQuestions} ${mistakes.count === 1 ? "verbleibt" : "verbleiben"}.` : "Alle gespeicherten Fehler korrigiert!";
    elements.correctionSummary.textContent = isCorrection && game?.finished
      ? `${cleared} ${cleared === 1 ? "Frage" : "Fragen"} korrigiert. ${remaining}` : "";
    for (const bestLabel of elements.modeCards.querySelectorAll("[data-mode-best]")) {
      const cardMode = bestLabel.dataset.modeBest;
      if (cardMode === "learn") continue;
      const requestedCount = cardMode === "mix" ? mixCount : cardMode === "photo" ? photoCount : otherCount;
      const count = getAllowedQuestionCounts(cardMode).includes(requestedCount) ? requestedCount : 7;
      const best = highscores.getBest(cardMode, count);
      bestLabel.textContent = best === null
        ? `Dein Rekord: noch keiner · ${count} Fragen`
        : `Dein Rekord: ${best}/${count}`;
    }
    elements.highscores.classList.toggle("hidden", isLearn || isCorrection);
    const best = highscores.getBest(selectedMode, Number(elements.count.value));
    elements.personalBest.textContent = best === null ? "Dein Rekord: noch keiner" : `Dein Rekord: ${best}/${elements.count.value}`;
    elements.highscoreStorage.textContent = highscores.persistent
      ? "Das Quiz speichert deine Rekorde nur in diesem Browser."
      : "Das Quiz speichert deine Rekorde nur für diese Sitzung.";
    const roundActive = Boolean(game && !game.finished);
    elements.resetRecords.disabled = roundActive || !highscores.hasRecords;
    elements.resetRecordsHint.classList.toggle("hidden", !roundActive);
    elements.countLabel.classList.toggle("hidden", isLearn || isCorrection);
    elements.learnTopics.classList.toggle("hidden", !isLearn);
    elements.autoLabel.classList.toggle("hidden", isLearn);
    elements.stats.classList.toggle("hidden", isLearn);
    elements.count.disabled = Boolean(game && !game.finished);
    elements.start.classList.toggle("hidden", isLearn || Boolean(game));
    elements.restart.classList.toggle("hidden", isLearn || !game || game.finished);
    elements.restart.textContent = game?.isPractice ? "Übung neu starten" : "Neustart";
    elements.practiceLabel.textContent = isCorrection ? "Fehler korrigieren · Übungsrunde ohne Rekordwertung" : "Fehler üben · Übungsrunde ohne Rekordwertung";
    elements.practiceLabel.classList.toggle("hidden", !game?.isPractice);
    elements.next.classList.toggle("hidden", !game || game.finished || !game.answered);
    elements.next.disabled = !game?.answered;
    elements.result.classList.toggle("hidden", !game?.finished);
    elements.totalRounds.textContent = String(game?.questions.length ?? (isCorrection ? Math.min(10, mistakes.count) : Number(elements.count.value)));
    elements.round.textContent = game ? String(Math.min(game.index + 1, game.questions.length)) : "–";
    const answered = game?.history.length ?? 0;
    const total = game?.questions.length ?? (isCorrection ? Math.min(10, mistakes.count) : Number(elements.count.value));
    elements.progress.max = Math.max(1, total);
    elements.progress.value = answered;
    elements.progressLabel.textContent = `${answered} von ${total} Fragen beantwortet`;
    elements.progress.hidden = isLearn;
    elements.progressLabel.hidden = isLearn;
    elements.questionTopic.textContent = ["mix", "correction"].includes(selectedMode) && game && !game.finished ? TOPIC_LABELS[mode] : "";
    elements.correctionActions.classList.toggle("hidden", !game?.answered || game.finished || game.selectedCode === currentQuestion(game)?.code || mode === "seat");
    elements.next.textContent = game && game.index === game.questions.length - 1 ? "Ergebnis ansehen" : "Weiter";
    elements.score.textContent = String(game?.score ?? 0);
    document.body.classList.toggle("quizActive", Boolean(game && !game.finished));
    document.body.classList.toggle("mapQuestion", Boolean(game && !game.finished && !isPhoto && mode !== "seat"));
    placeRestart();
    elements.quizControls.classList.toggle("hidden", isLearn);

    if (isLearn) {
      elements.question.textContent = Object.values(learnTopics).some((checkbox) => checkbox.checked)
        ? "Wähle einen Ort oder ein Gebiet auf der Karte." : "Wähle mindestens ein Thema aus.";
      elements.options.classList.add("hidden");
      return;
    }
    if (!game) {
      if (isCorrection) {
        elements.question.textContent = mistakes.count ? `${openQuestions} aus früheren Runden.` : "Du hast keine offenen Fehler. Wenn du eine Frage im Quiz falsch beantwortest, erscheint sie hier.";
        elements.options.classList.add("hidden");
        setFeedback(mistakes.count ? "Drücke Start, um deine Fehler zu korrigieren." : "");
        return;
      }
      elements.question.textContent = {
        mix: "Fragen aus acht Kartenthemen.",
        photo: "Erkenne die Sehenswürdigkeit auf dem Foto.",
        seat: "Ordne den markierten Gebieten ihren Verwaltungssitz zu.",
      }[mode] ?? "Wähle einen Ort auf der Karte oder starte das Quiz.";
      elements.options.classList.add("hidden");
      setFeedback("");
      return;
    }
    if (game.finished) {
      elements.settings.open = true;
      elements.question.textContent = "Geschafft!";
      elements.finalScore.textContent = String(game.score);
      elements.finalTotal.textContent = String(game.questions.length);
      elements.highscoreResult.textContent = highscoreMessage(roundRecord);
      renderReview(game);
      elements.options.classList.add("hidden");
      setFeedback("");
      return;
    }

    const target = currentQuestion(game);
    if (mode === "photo") {
      elements.question.textContent = "Welche Sehenswürdigkeit siehst du?";
      renderOptions(game, mode);
      return;
    }
    const name = document.createElement("strong");
    name.className = "question__target";
    name.textContent = target.name;
    if (mode === "wbv") {
      name.classList.add("question__target--inline");
      elements.question.replaceChildren("Wo liegt das Verbandsgebiet des ", name, "?");
    } else {
      elements.question.replaceChildren(document.createTextNode(mode === "seat" ? "Wähle den Verwaltungssitz von:" : "Finde auf der Karte: "), name);
    }
    renderOptions(game, mode);
  }
  return { render, setFeedback, photoReady: () => photo.ready, destroy() { phone.removeEventListener("change", placeRestart); photo.destroy(); } };
}
