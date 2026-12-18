import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";
import {
  MAP_TOPICS, answer, createCorrectionGame, createGame, createRetryGame, currentQuestion,
  getAllowedQuestionCounts, getMistakeReview, makePhotoOptions, makeSeatOptions, nextQuestion, questionTopic,
} from "../src/game.js";
import { createHighscores } from "../src/highscores.js";
import { createMistakes } from "../src/mistakes.js";

const random = () => 0.42;

function storage() {
  const values = new Map();
  return {
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test("all 140 catalog entries match exactly one SVG target and image", async () => {
  const svg = (await Promise.all(["map", "wbv"].map(name =>
    readFile(new URL(`../src/data/${name}.svg`, import.meta.url), "utf8")))).join("");
  const items = Object.values(MAP_TOPICS).flat();
  const ids = [...svg.matchAll(/\bid="([^"]+)"/g)].map(([, id]) => id);
  assert.equal(items.length, 140);
  assert.equal(new Set(ids).size, items.length);
  assert.deepEqual(ids.sort(), items.map(item => item.code).sort());
  assert.equal(new Set(items.map(item => item.image)).size, items.length);
  await Promise.all(items.map(async item => {
    if (item.code.startsWith("wbv-")) {
      assert.equal(item.image, `wbv.svg#${item.code}`);
      assert.ok(item.office);
      assert.match(new URL(item.url).protocol, /^https?:$/);
      return;
    }
    assert.ok((await stat(new URL(`../assets/media/${item.image}`, import.meta.url))).size > 0);
    assert.equal(new URL(item.wikipedia_url).hostname, "de.wikipedia.org");
  }));
});

test("WBV covers the 27 official association numbers and supports corrections", () => {
  assert.deepEqual(getAllowedQuestionCounts("wbv"), [3, 5, 7, 10, 15, 20, 25, 27]);
  assert.deepEqual(MAP_TOPICS.wbv.map(item => item.code),
    [1, 2, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 22, 23, 24, 25, 27, 28, 30, 31]
      .map(number => `wbv-${number}`));
  const game = createCorrectionGame([{ topic: "wbv", code: "wbv-20" }]);
  assert.equal(currentQuestion(game).name, "WBV Müritz");
  answer(game, "wbv-17");
  nextQuestion(game);
  assert.equal(getMistakeReview(game)[0].question, "Wo liegt das Verbandsgebiet des WBV Müritz?");
});

test("each single-topic round has unique targets and offers the full pool", () => {
  const pools = { ...MAP_TOPICS, seat: MAP_TOPICS.map, photo: MAP_TOPICS.sight };
  for (const [mode, pool] of Object.entries(pools)) {
    const counts = getAllowedQuestionCounts(mode);
    assert.equal(counts.at(-1), pool.length);
    for (const count of counts) {
      const round = createGame(mode, count, random);
      assert.equal(new Set(round.questions.map(item => item.code)).size, count);
    }
    assert.throws(() => createGame(mode, pool.length + 1));
  }
});

test("MV-Mix balances all eight topics without repeating a target", () => {
  for (const count of getAllowedQuestionCounts("mix")) {
    const round = createGame("mix", count, random);
    const topics = Object.groupBy(round.questions, item => questionTopic(round, item));
    assert.equal(Object.keys(topics).length, Math.min(count, 8));
    if (count >= 8) assert.deepEqual(Object.keys(topics).sort(), Object.keys(MAP_TOPICS).sort());
    assert.equal(new Set(round.questions.map(item => item.code)).size, count);
    for (const items of Object.values(topics)) {
      assert.ok(items.length >= Math.floor(count / 8) && items.length <= Math.ceil(count / 8));
    }
  }
});

test("seat and photo choices are stable, unique, and include the correct answer", () => {
  for (const [mode, makeOptions, label] of [["seat", makeSeatOptions, "seat"], ["photo", makePhotoOptions, "name"]]) {
    const round = createGame(mode, getAllowedQuestionCounts(mode).at(-1), random);
    for (const item of round.questions) {
      const options = makeOptions(round, random);
      assert.equal(options.length, 4);
      assert.equal(new Set(options.map(option => option[label])).size, 4);
      assert.equal(makeOptions(round), options);
      assert.equal(answer(round, "unknown"), null);
      assert.equal(answer(round, item.code), true);
      assert.equal(answer(round, item.code), null);
      assert.equal(nextQuestion(round), true);
    }
    assert.equal(round.score, round.questions.length);
  }
});

test("records are written only after round completion and exclude retries", () => {
  const memory = storage();
  const records = createHighscores(() => memory);
  const round = createGame("island", 3, random);
  const correct = round.questions[0];
  const wrong = MAP_TOPICS.island.find(item => item !== correct);
  assert.equal(answer(round, wrong.code), false);
  nextQuestion(round);
  for (let i = 0; i < 2; i++) {
    answer(round, currentQuestion(round).code);
    assert.equal(records.recordCompletedRound(round), null);
    nextQuestion(round);
  }
  assert.equal(records.recordCompletedRound(round).best, 2);
  assert.equal(createHighscores(() => memory).getBest("island", 3), 2);
  assert.equal(records.getBest("island", 5), null);
  assert.deepEqual(getMistakeReview(round).map(item => item.correctAnswer), [correct.name]);
  const retry = createRetryGame(round, random);
  assert.equal(retry.questions.length, 1);
  assert.equal(currentQuestion(retry), correct);
  answer(retry, correct.code);
  nextQuestion(retry);
  assert.equal(records.recordCompletedRound(retry), null);
  assert.equal(records.resetRecord("island", 3), true);
  assert.equal(createHighscores(() => memory).getBest("island", 3), null);
});

test("stored map mistakes are shared with mix and kept separate from photo", () => {
  const memory = storage();
  const saved = createMistakes(() => memory);
  const mixed = createGame("mix", 8, random);
  while (questionTopic(mixed) !== "sight") {
    answer(mixed, currentQuestion(mixed).code);
    saved.recordAnswer(mixed);
    nextQuestion(mixed);
  }
  const code = currentQuestion(mixed).code;
  const wrong = MAP_TOPICS.sight.find(item => item.code !== code).code;
  answer(mixed, wrong);
  assert.equal(saved.recordAnswer(mixed).streak, 0);
  assert.equal(saved.recordAnswer(mixed), null);

  const photo = createCorrectionGame([{ topic: "photo", code }], random);
  const choices = makePhotoOptions(photo, random);
  answer(photo, choices.find(item => item.code !== code).code);
  saved.recordAnswer(photo);
  const restarted = createMistakes(() => memory);
  assert.equal(restarted.count, 2);

  for (const streak of [1, 2]) {
    const practice = createCorrectionGame([{ topic: "sight", code }], random);
    answer(practice, code);
    assert.deepEqual(restarted.recordAnswer(practice), { streak, cleared: streak === 2 });
  }
  assert.deepEqual(restarted.entries, [{ topic: "photo", code, streak: 0 }]);
});
