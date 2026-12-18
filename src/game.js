import catalog from "./data/catalog.js";
import wbv from "./data/wbv.js";

export const LAYERS = [...catalog.layers, wbv];
export const MAP_TOPICS = Object.freeze(Object.fromEntries(LAYERS.map(layer => [
  layer.id, Object.freeze(layer.items.map(item => Object.freeze({
    ...item, code: item.id, seat: item.answer,
  }))),
])));
export const TOPIC_LABELS = Object.freeze(Object.fromEntries(
  [...catalog.modes, wbv].map(({ id, label }) => [id, label]),
));

const REGIONS = MAP_TOPICS.map;
const SIGHTS = MAP_TOPICS.sight;
const MIX_TOPICS = [...catalog.modes.find(mode => mode.id === "mix").members, wbv.id];

export function shuffle(items, random = Math.random) {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function questionTopic(game, target = currentQuestion(game)) {
  return game?.mode === "mix" || game?.mode === "correction" ? target?.topic : game?.mode;
}

function questionKey(game, target) {
  return game.mode === "mix" || game.mode === "correction" ? target.key : target.code;
}

export function resolveQuestion(topic, code) {
  const items = topic === "seat" ? REGIONS : topic === "photo" ? SIGHTS : MAP_TOPICS[topic];
  return Array.isArray(items) ? items.find(item => item.code === code) ?? null : null;
}

export function createCorrectionGame(references, random = Math.random) {
  if (!Array.isArray(references) || !references.length || references.length > 10) throw new Error("Expected 1 to 10 saved questions");
  const seen = new Set();
  const questions = references.map(({ topic, code }) => {
    const target = resolveQuestion(topic, code);
    const key = `${topic}:${code}`;
    if (!target || seen.has(key)) throw new Error("Invalid or duplicate saved question");
    seen.add(key);
    return { ...target, topic, key };
  });
  return newRound("correction", shuffle(questions, random), true);
}

function createMixedQuestions(count, random) {
  const topics = shuffle(MIX_TOPICS, random);
  const questions = topics.flatMap((topic, index) => {
    const size = Math.floor(count / topics.length) + (index < count % topics.length ? 1 : 0);
    return shuffle(MAP_TOPICS[topic], random).slice(0, size)
      .map(item => ({ ...item, topic, key: `${topic}:${item.code}` }));
  });
  return shuffle(questions, random);
}

const STANDARD_COUNTS = [3, 5, 7, 10, 15, 20, 25, 30];

export function getAllowedQuestionCounts(mode) {
  if (mode === "mix") return [7, 8, 10, 15, 20];
  const size = (mode === "seat" ? REGIONS : mode === "photo" ? SIGHTS : MAP_TOPICS[mode])?.length;
  if (!size) return [];
  return [...STANDARD_COUNTS.filter(count => count < size), size];
}

export function createGame(mode, count, random = Math.random) {
  const allowedCounts = getAllowedQuestionCounts(mode);
  if (!allowedCounts.length) throw new Error("Unknown mode");
  if (!allowedCounts.includes(count)) {
    throw new Error("Invalid question count");
  }
  return newRound(mode, mode === "mix" ? createMixedQuestions(count, random)
    : shuffle(mode === "seat" ? REGIONS : mode === "photo" ? SIGHTS : MAP_TOPICS[mode], random).slice(0, count));
}

function newRound(mode, questions, isPractice = false) {
  return {
    mode,
    questions,
    isPractice,
    history: [],
    index: 0,
    score: 0,
    answered: false,
    selectedCode: null,
    options: [],
    finished: false,
  };
}

export function createRetryGame(completedGame, random = Math.random) {
  if (!completedGame?.finished) throw new Error("A finished round is required");
  const missed = new Set(completedGame.history.filter(({ correct }) => !correct).map(({ questionKey, questionCode }) => questionKey ?? questionCode));
  const questions = completedGame.questions.filter(target => missed.has(questionKey(completedGame, target)));
  if (!questions.length) throw new Error("No mistakes to retry");
  return newRound(completedGame.mode, shuffle(questions, random), true);
}

export function questionText(mode, target) {
  if (mode === "photo") return "Welche Sehenswürdigkeit siehst du?";
  if (mode === "wbv") return `Wo liegt das Verbandsgebiet des ${target.name}?`;
  if (mode === "river") return `Wo fließt ${target.name}?`;
  if (mode === "seat") return `Wo ist der Verwaltungssitz von ${target.name}?`;
  return `Wo liegt ${target.name}?`;
}

export function getMistakeReview(game) {
  if (!game?.finished) return [];
  return game.history.filter(({ correct }) => !correct).map(({ questionCode, questionKey: key, selectedCode }) => {
    const target = game.questions.find(item => questionKey(game, item) === (key ?? questionCode));
    const topic = questionTopic(game, target);
    const items = topic === "seat" ? REGIONS : topic === "photo" ? SIGHTS : MAP_TOPICS[topic];
    const selected = items.find(({ code }) => code === selectedCode);
    return {
      question: topic === "photo" ? `Bilderquiz: ${target.name}` : questionText(topic, target),
      selectedAnswer: topic === "seat" ? selected.seat : selected.name,
      correctAnswer: topic === "seat" ? target.seat : target.name,
    };
  });
}

export function currentQuestion(game) {
  return game.questions[game.index] ?? null;
}

export function makeSeatOptions(game, random = Math.random) {
  const target = currentQuestion(game);
  if (!target || questionTopic(game, target) !== "seat") return [];
  if (game.options.length) return game.options;
  const distractors = shuffle(REGIONS.filter(item => item.seat !== target.seat), random).slice(0, 3);
  game.options = shuffle([target, ...distractors], random);
  return game.options;
}

export function makePhotoOptions(game, random = Math.random) {
  const target = currentQuestion(game);
  if (!target || questionTopic(game, target) !== "photo") return [];
  if (game.options.length) return game.options;
  game.options = shuffle([target, ...shuffle(SIGHTS.filter(item => item.code !== target.code), random).slice(0, 3)], random);
  return game.options;
}

export function answer(game, selectedCode) {
  if (game.finished || game.answered) return null;
  const target = currentQuestion(game);
  if (!target) return null;
  const topic = questionTopic(game, target);
  const valid = topic === "seat" || topic === "photo"
    ? game.options.some((option) => option.code === selectedCode)
    : MAP_TOPICS[topic].some((item) => item.code === selectedCode);
  if (!valid) return null;
  const correct = target.code === selectedCode;
  game.answered = true;
  game.selectedCode = selectedCode;
  game.history.push({ questionCode: target.code, selectedCode, correct,
    ...(game.mode === "mix" || game.mode === "correction" ? { topic, questionKey: target.key } : {}),
  });
  if (correct) game.score += 1;
  return correct;
}

export function nextQuestion(game) {
  if (!game.answered || game.finished) return false;
  game.index += 1;
  game.answered = false;
  game.selectedCode = null;
  game.options = [];
  game.finished = game.index >= game.questions.length;
  return true;
}
