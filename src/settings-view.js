import { createEvents } from "./events.js";
import { getAllowedQuestionCounts } from "./game.js";

export function createSettingsView({ updateWorkspaceTop, getState, highscores, onResetRecords }) {
  const events = createEvents();
  const elements = {
    cancelResetRecords: document.querySelector("#cancelResetRecords"),
    changeTopic: document.querySelector("#changeTopic"),
    closeTopics: document.querySelector("#closeTopics"),
    count: document.querySelector("#count"),
    learnTopics: document.querySelector("#learnTopics"),
    modeCards: document.querySelector("#modeCards"),
    personalBest: document.querySelector("#personalBest"),
    resetAllRecords: document.querySelector("#resetAllRecords"),
    resetRecords: document.querySelector("#resetRecords"),
    resetRecordsDescription: document.querySelector("#resetRecordsDescription"),
    resetRecordsDialog: document.querySelector("#resetRecordsDialog"),
    resetRecordsError: document.querySelector("#resetRecordsError"),
    resetRecordsForm: document.querySelector("#resetRecordsForm"),
    resetRecordsStatus: document.querySelector("#resetRecordsStatus"),
    resetSelectedLabel: document.querySelector("#resetSelectedLabel"),
    resetSelectedRecord: document.querySelector("#resetSelectedRecord"),
    topicDialog: document.querySelector("#topicDialog"),
    topicDialogContent: document.querySelector("#topicDialogContent"),
    topicLaunch: document.querySelector("#topicLaunch"),
    topicSwitcher: document.querySelector("#topicSwitcher"),
  };
  const modeInputs = [...elements.modeCards.querySelectorAll('input[name="mode"]')];
  let countMode;
  function updateCountOptions(mode, requested) {
    if (countMode === mode) return;
    countMode = mode;
    const counts = getAllowedQuestionCounts(mode);
    elements.count.replaceChildren(...counts.map(count => new Option(count, count)));
    elements.count.value = String(counts.includes(requested) ? requested : 7);
  }
  function compactTopicSelection() {
    if (elements.topicDialogContent.contains(elements.modeCards)) return;
    elements.topicDialogContent.append(elements.modeCards);
    elements.topicSwitcher.append(document.querySelector("#quizLink"));
    elements.topicLaunch.classList.add("hidden");
    document.querySelector("#intro").classList.add("hidden");
    elements.topicSwitcher.classList.remove("hidden");
    updateWorkspaceTop();
  }
  let savedTopics;
  try {
    savedTopics = JSON.parse(localStorage.getItem("mvQuizLearnTopics"));
  } catch { /* Keep the default selection. */ }

  const learnTopics = Object.fromEntries([...elements.learnTopics.querySelectorAll("[data-learn-topic]")].map(checkbox => {
    const topic = checkbox.dataset.learnTopic;
    if (typeof savedTopics?.[topic] === "boolean") checkbox.checked = savedTopics[topic];
    return [topic, checkbox];
  }));

  events.on(elements.changeTopic, "click", () => {
    elements.topicDialog.showModal();
    modeInputs.find((input) => input.checked).focus();
  });
  events.on(elements.closeTopics, "click", () => elements.topicDialog.close());
  events.on(elements.topicDialog, "close", () => {
    if (!elements.topicDialog.open) elements.changeTopic.focus({ preventScroll: true });
  });

  let resetTarget = null;
  function updateResetDescription() {
    elements.resetRecordsDescription.textContent = elements.resetAllRecords.checked
      ? "Das Quiz löscht in diesem Browser alle Rekorde für alle Modi und Fragenanzahlen."
      : `Das Quiz löscht nur den Rekord für ${resetTarget.label} mit ${resetTarget.count} Fragen.`;
  }

  events.on(elements.resetRecords, "click", () => {
    const { game, selectedMode } = getState();
    if ((game && !game.finished) || !highscores.hasRecords) return;
    resetTarget = { mode: selectedMode, count: Number(elements.count.value), label: document.querySelector(`#mode-${selectedMode}-title`).textContent };
    const hasSelectedRecord = highscores.getBest(resetTarget.mode, resetTarget.count) !== null;
    elements.resetSelectedLabel.textContent = `Diesen Rekord: ${resetTarget.label}, ${resetTarget.count} Fragen`;
    elements.resetSelectedRecord.disabled = !hasSelectedRecord;
    elements.resetSelectedRecord.checked = hasSelectedRecord;
    elements.resetAllRecords.checked = !hasSelectedRecord;
    elements.resetRecordsError.textContent = "";
    elements.resetRecordsStatus.textContent = "";
    updateResetDescription();
    elements.resetRecordsDialog.showModal();
    elements.cancelResetRecords.focus();
  });
  for (const input of [elements.resetSelectedRecord, elements.resetAllRecords]) {
    events.on(input, "change", updateResetDescription);
  }
  events.on(elements.cancelResetRecords, "click", () => elements.resetRecordsDialog.close());
  events.on(elements.resetRecordsDialog, "close", () => {
    // A queued close event may arrive after the dialog has already been reopened.
    if (elements.resetRecordsDialog.open) return;
    resetTarget = null;
    (elements.resetRecords.disabled ? elements.personalBest : elements.resetRecords).focus();
  });
  events.on(elements.resetRecordsForm, "submit", (event) => {
    event.preventDefault();
    if (!resetTarget || !elements.resetRecordsDialog.open) return;
    const all = elements.resetAllRecords.checked;
    const success = onResetRecords(all, resetTarget);
    if (!success) {
      elements.resetRecordsError.textContent = "Die Rekorde konnten nicht zurückgesetzt werden. Bitte versuche es erneut.";
      return;
    }
    elements.resetRecordsStatus.textContent = all ? "Alle Rekorde zurückgesetzt." : "Rekord zurückgesetzt.";
    elements.resetRecordsDialog.close();
  });

  function saveLearnTopics() {
    try { localStorage.setItem("mvQuizLearnTopics", JSON.stringify(Object.fromEntries(Object.entries(learnTopics).map(([topic, input]) => [topic, input.checked])))); } catch { /* In-memory selection remains active. */ }
  }
  return { destroy: events.destroy, saveLearnTopics, updateCountOptions, compactTopicSelection, learnTopics, modeInputs };
}
