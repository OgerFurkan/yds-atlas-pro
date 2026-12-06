import assert from "node:assert/strict";

const feedbackClass = (correct) => (correct ? "bg-emerald-50" : "bg-red-50");
const confidenceLabels = ["Zor hatırladım", "Hatırladım", "Kolay hatırladım"];
const factors = [0.6, 0.85, 1];
export const root = "/api/learning/online";

export async function measuredClick(page, button, metrics, phase, kind, expected) {
  assert.ok(await button.isEnabled(), `${phase}/${kind} must accept the next action`);
  await button.evaluate(
    (node, spec) => {
      node.addEventListener(
        "click",
        () => {
          const current = () => document.querySelector("section[data-phase][data-group]");
          const query = (s) => document.querySelector(s);
          const actionable = () =>
            query(
              "#atlas-card-flip,button[data-matching-side=left]:enabled,#question-choices button:enabled",
            );
          const ready = (el) =>
            el instanceof HTMLButtonElement &&
            !el.disabled &&
            el.getAttribute("aria-disabled") !== "true";
          function signature() {
            return [
              current()?.dataset.phase,
              current()?.dataset.group,
              query("#atlas-card-flip")?.textContent,
              query("#matching-board")?.textContent,
              query("#question-sentence h2")?.textContent,
            ].join("|");
          }
          const before = signature();
          const label = node.querySelector("span.flex-1")?.textContent;
          const start = performance.now();
          function frame() {
            let done;
            switch (spec.kind) {
              case "first":
                done = node.getAttribute("aria-pressed") === "true";
                break;
              case "answer": {
                const choice = node.isConnected
                  ? node
                  : [
                      ...document.querySelectorAll(
                        "#question-choices button,#matching-board button[data-matching-side]",
                      ),
                    ].find((item) => item.querySelector("span.flex-1")?.textContent === label);
                done = choice?.classList.contains(spec.expected);
                break;
              }
              case "retry":
                done = !query("#matching-retry");
                break;
              case "confidence":
                done = ready(query("#question-next"));
                break;
              default:
                done = Boolean(
                  query("[data-result-pending]") ||
                    current()?.dataset.phase === "complete" ||
                    (ready(actionable()) &&
                      (signature() !== before ||
                        (node.id === "question-next" && !query("#question-next")))),
                );
            }
            const ms = performance.now() - start;
            if (done) window.atlasMeasuredInteraction = ms;
            if (!done && ms < 8_000) requestAnimationFrame(frame);
          }
          window.atlasMeasuredInteraction = null;
          requestAnimationFrame(frame);
        },
        { capture: true, once: true },
      );
    },
    { kind, expected },
  );
  await button.click();
  try {
    await page.waitForFunction(() => Number.isFinite(window.atlasMeasuredInteraction), null, {
      timeout: 8500,
    });
  } catch (error) {
    const status = await page.evaluate(() => ({
      phase: document.querySelector("section[data-phase]")?.dataset.phase,
      group: document.querySelector("section[data-group]")?.dataset.group,
      classNames: [...document.querySelectorAll("#matching-board button")].map((node) => [
        node.textContent,
        node.classList.contains("bg-red-50"),
        node.classList.contains("bg-emerald-50"),
        node.disabled,
      ]),
      notices: [...document.querySelectorAll('[role="alert"]')].map((node) => node.textContent),
    }));
    throw new Error(
      `UI interaction did not paint: ${phase}/${kind}/${expected} ${JSON.stringify(status)}`,
      { cause: error },
    );
  }
  metrics.push({ phase, kind, ms: await page.evaluate(() => window.atlasMeasuredInteraction) });
}

function chooseText(page, scope, text) {
  return scope.filter({ has: page.getByText(text, { exact: true }) });
}

const normalize = (s) => s.trim().toLocaleLowerCase("en");

export async function playRanked(
  page,
  deck,
  words,
  { challenge, disconnect, afterResume, uniformConfidence, paceMs = 0 },
) {
  const measure = [];
  const section = page.locator("section[data-phase][data-group]");
  const score = new Map(words.map((word) => [word.id, { match: 20, meaning: 0, context: 0 }]));
  const byWord = (text) => deck.find(({ word }) => normalize(word) === normalize(text));
  const byMeaning = (text) => deck.find(({ meaning }) => meaning === text);
  let wrongPair = false;
  let wrongAnswer = false;
  let disconnected = false;
  let offlinePairs = 0;
  let reloaded = false;
  const flashcards = new Map();
  const confidenceCounts = [0, 0, 0];
  const finalStarted = new Set();
  const click = async (button, phase, kind, expected) => {
    if (paceMs) await new Promise((resolve) => setTimeout(resolve, paceMs));
    await measuredClick(page, button, measure, phase, kind, expected);
  };
  for (let i = 0; i < 520; i++) {
    const phase = await section.getAttribute("data-phase");
    const group = Number(await section.getAttribute("data-group"));
    if (phase === "complete") break;
    const final = phase.startsWith("final-");
    if (final) finalStarted.add(phase);
    if (phase === "final-matching" && disconnect && !disconnected) {
      disconnected = true;
      await page.context().setOffline(true);
    }
    if (phase === "flashcards") {
      flashcards.set(group, (flashcards.get(group) ?? 0) + 1);
      await click(page.locator("#atlas-card-flip"), phase, "first");
      await click(page.locator("#flashcard-next"), phase, "continue");
    } else if (phase.endsWith("matching")) {
      const retry = page.locator("#matching-retry");
      const next = page.locator("#matching-next");
      if (await retry.isVisible()) {
        await click(retry, phase, "retry");
        continue;
      }
      if (await next.isVisible()) {
        await click(next, phase, "continue");
        continue;
      }
      const options = (side) =>
        page.locator(`button[data-matching-side=${side}]:not(.bg-emerald-50)`);
      const left = options("left").first();
      const current = byWord((await left.textContent()) ?? "");
      assert.ok(current);
      const wrong = Boolean(
        challenge && final && !wrongPair && (await options("right").count()) > 1,
      );
      const right = wrong
        ? options("right")
            .filter({ hasNot: page.getByText(current.meaning, { exact: true }) })
            .first()
        : chooseText(page, options("right"), current.meaning);
      if (wrong) {
        wrongPair = true;
        const other = byMeaning(((await right.textContent()) ?? "").trim());
        assert.ok(other);
        score.get(current.id).match -= 10;
        score.get(other.id).match -= 10;
      }
      await click(left, phase, "first");
      await click(right, phase, "answer", feedbackClass(!wrong));
      if (disconnect && disconnected && !reloaded && !wrong && ++offlinePairs === 2) {
        const aligned = page.locator("#matching-board [data-matching-side=left].bg-emerald-50");
        const visible = await aligned.count();
        await page.context().setOffline(false);
        await page.reload();
        await page.waitForFunction(
          (count) =>
            document.querySelectorAll("#matching-board [data-matching-side=left].bg-emerald-50")
              .length === count,
          visible,
        );
        await afterResume();
        reloaded = true;
      }
    } else {
      const context = phase.endsWith("context");
      const prompt = (await page.locator("#question-sentence h2").textContent()) ?? "";
      const entry = context ? deck[Number(prompt.match(/^Marker (\d+)/)?.[1])] : byWord(prompt);
      assert.ok(entry, "The prompt must correspond to the owned fixture");
      const opts = page.locator("#question-choices button");
      const correct = context ? entry.word : entry.meaning;
      const wrong = Boolean(challenge && !wrongAnswer && phase === "final-meaning");
      const wanted = wrong
        ? opts.filter({ hasNot: page.getByText(correct, { exact: true }) }).first()
        : chooseText(page, opts, correct);
      await click(wanted, phase, "answer", feedbackClass(!wrong));
      if (wrong) wrongAnswer = true;
      if (final && !wrong) {
        const choice = uniformConfidence ?? entry.index % 3;
        await click(
          page.getByRole("button", { name: confidenceLabels[choice], exact: true }),
          phase,
          "confidence",
        );
        confidenceCounts[choice]++;
        score.get(entry.id)[context ? "context" : "meaning"] =
          (context ? 50 : 30) * factors[choice];
      }
      await click(page.locator("#question-next"), phase, "continue");
    }
  }
  assert.equal(await section.getAttribute("data-phase"), "complete");
  assert.deepEqual([...finalStarted], ["final-matching", "final-meaning", "final-context"]);
  if (challenge) assert.ok(wrongPair && wrongAnswer && confidenceCounts.every((n) => n > 0));
  if (disconnect) assert.ok(reloaded && offlinePairs === 2);
  const expected = words
    .map(({ id, word }) => {
      const parts = score.get(id);
      return { word, score: Math.round(parts.match + parts.meaning + parts.context) };
    })
    .sort((a, b) => a.word.localeCompare(b.word));
  return {
    measure,
    expected,
    groups: [...flashcards.values()],
    wrongPair,
    wrongAnswer,
    confidenceCounts,
    offlinePairs,
    reloaded,
  };
}

export function distribution(values) {
  const order = values.toSorted((a, b) => a - b);
  const at = (p) => Math.round(order[Math.ceil(p * order.length) - 1] * 10) / 10;
  if (!order.length) return { n: 0 };
  return { n: order.length, p50: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) };
}
