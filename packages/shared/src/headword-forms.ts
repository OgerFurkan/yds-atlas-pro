import { escapeRegExp } from "./regexp";
import { wordKey } from "./word-key";

type Form =
  | "base"
  | "third"
  | "past"
  | "participle"
  | "progressive"
  | "plural"
  | "comparative"
  | "superlative";
type Entry = { word: string; partOfSpeech?: string };

const irregularVerbs: Record<string, readonly [string, string]> = {
  be: ["was/were", "been"],
  become: ["became", "become"],
  begin: ["began", "begun"],
  break: ["broke", "broken"],
  bring: ["brought", "brought"],
  build: ["built", "built"],
  buy: ["bought", "bought"],
  catch: ["caught", "caught"],
  choose: ["chose", "chosen"],
  come: ["came", "come"],
  do: ["did", "done"],
  draw: ["drew", "drawn"],
  drink: ["drank", "drunk"],
  drive: ["drove", "driven"],
  eat: ["ate", "eaten"],
  fall: ["fell", "fallen"],
  feel: ["felt", "felt"],
  find: ["found", "found"],
  fly: ["flew", "flown"],
  forget: ["forgot", "forgotten"],
  get: ["got", "got/gotten"],
  give: ["gave", "given"],
  go: ["went", "gone"],
  grow: ["grew", "grown"],
  have: ["had", "had"],
  hear: ["heard", "heard"],
  hold: ["held", "held"],
  keep: ["kept", "kept"],
  know: ["knew", "known"],
  lead: ["led", "led"],
  leave: ["left", "left"],
  lose: ["lost", "lost"],
  make: ["made", "made"],
  meet: ["met", "met"],
  pay: ["paid", "paid"],
  put: ["put", "put"],
  read: ["read", "read"],
  run: ["ran", "run"],
  say: ["said", "said"],
  see: ["saw", "seen"],
  sell: ["sold", "sold"],
  send: ["sent", "sent"],
  set: ["set", "set"],
  show: ["showed", "shown/showed"],
  sing: ["sang", "sung"],
  sit: ["sat", "sat"],
  speak: ["spoke", "spoken"],
  stand: ["stood", "stood"],
  take: ["took", "taken"],
  teach: ["taught", "taught"],
  tell: ["told", "told"],
  think: ["thought", "thought"],
  understand: ["understood", "understood"],
  wear: ["wore", "worn"],
  win: ["won", "won"],
  write: ["wrote", "written"],
};
const irregularPlurals: Record<string, string> = {
  child: "children",
  foot: "feet",
  goose: "geese",
  man: "men",
  mouse: "mice",
  person: "people/persons",
  tooth: "teeth",
  woman: "women",
  analysis: "analyses",
  crisis: "crises",
  thesis: "theses",
  potato: "potatoes",
  tomato: "tomatoes",
  hero: "heroes",
  criterion: "criteria",
  phenomenon: "phenomena",
  knife: "knives",
  leaf: "leaves",
  life: "lives",
  wife: "wives",
  fish: "fish/fishes",
  deer: "deer",
  sheep: "sheep",
  species: "species",
};
const irregularAdjectives: Record<string, readonly [string, string]> = {
  good: ["better", "best"],
  bad: ["worse", "worst"],
  far: ["farther/further", "farthest/furthest"],
};
// Final stress cannot be inferred reliably from spelling. Include common productive cases explicitly.
const stressDoubles = new Set(
  "admit begin commit control defer equip forget infer occur omit permit prefer refer regret submit transfer".split(
    " ",
  ),
);

function doubledStem(word: string) {
  if (word.endsWith("c")) return word + "k";
  if (word === "quiz") return "quizz";
  const cvc = /[^aeiou][aeiou][bdgklmnprt]$/.test(word);
  const short = /^[^aeiou]+[aeiou][^aeiou]$/.test(word) && !/[aeiou][^aeiou]+[aeiou]/.test(word);
  return cvc && (short || stressDoubles.has(word)) ? word + word.at(-1) : word;
}

function sForm(word: string) {
  if (word === "quiz") return "quizzes";
  if (/[^aeiou]y$/.test(word)) return word.slice(0, -1) + "ies";
  return word + (/(?:s|x|z|ch|sh)$/.test(word) ? "es" : "s");
}

function verbForms(word: string): Array<[Form, string]> {
  const stem = doubledStem(word);
  const past = /[^aeiou]y$/.test(word)
    ? word.slice(0, -1) + "ied"
    : word.endsWith("e")
      ? word + "d"
      : stem + "ed";
  const endings = Object.hasOwn(irregularVerbs, word) ? irregularVerbs[word] : [past, past];
  const progressive = word.endsWith("ie")
    ? word.slice(0, -2) + "ying"
    : /[^eoy]e$/.test(word) && word !== "be" && word !== "singe"
      ? word.slice(0, -1) + "ing"
      : stem + "ing";
  return [
    [
      "third",
      word === "be"
        ? "am/is/are"
        : word === "have"
          ? "has"
          : ["do", "go"].includes(word)
            ? word + "es"
            : sForm(word),
    ],
    ["past", endings[0]],
    ["participle", endings[1]],
    ["progressive", progressive],
  ];
}

function endings(word: string, pos: string): Array<[Form, string]> {
  if (/^(?:verb|phrasal verb)\b/.test(pos)) return verbForms(word);
  if (/^noun\b/.test(pos))
    return [
      ["plural", Object.hasOwn(irregularPlurals, word) ? irregularPlurals[word] : sForm(word)],
    ];
  if (!/^adjective\b/.test(pos)) return [];
  if (Object.hasOwn(irregularAdjectives, word)) {
    const [comparative, superlative] = irregularAdjectives[word];
    return [
      ["comparative", comparative],
      ["superlative", superlative],
    ];
  }
  if (!/^[a-z]+$/.test(word) || (word.match(/[aeiouy]+/g)?.length ?? 0) > 2) return [];
  if (/[^aeiou]y$/.test(word))
    return [
      ["comparative", word.slice(0, -1) + "ier"],
      ["superlative", word.slice(0, -1) + "iest"],
    ];
  // Long/non-gradably used adjectives are matched exactly; only short synthetic forms here.
  if ((word.match(/[aeiou]+/g)?.length ?? 0) > (word.endsWith("e") ? 2 : 1) || word.length > 6)
    return [];
  const stem = word.endsWith("e") ? word.slice(0, -1) : doubledStem(word);
  return [
    ["comparative", stem + "er"],
    ["superlative", stem + "est"],
  ];
}

export function headwordForms(entry: Entry) {
  const base = wordKey(entry.word);
  const pos = wordKey(entry.partOfSpeech ?? "");
  const forms = new Map<string, Form>([[base, "base"]]);
  if (!/^[a-z]+(?:[ '-][a-z]+)*$/.test(base)) return forms;
  const parts = base.split(" ");
  const index = /^noun\b/.test(pos) ? parts.length - 1 : 0;
  if (parts.length > 1 && !/^(?:verb|phrasal verb|noun)\b/.test(pos)) return forms;
  for (const [kind, values] of endings(parts[index], pos)) {
    for (const value of values.split("/")) {
      const inflected = parts.map((part, i) => (i === index ? value : part)).join(" ");
      if (!forms.has(inflected)) forms.set(inflected, kind);
    }
  }
  return forms;
}

export function headwordMatcher(entry: Entry) {
  const forms = headwordForms(entry);
  const choices = [...forms.keys()].filter(Boolean).sort((a, b) => b.length - a.length);
  const expression = choices
    .map((value) => escapeRegExp(value).replaceAll(" ", "\\s+").replaceAll("'", "['’]"))
    .join("|");
  const adjacent = "[\\p{L}\\p{M}\\p{N}_'’-]";
  const pattern = expression
    ? new RegExp(`(?<!${adjacent})(?:${expression})(?!${adjacent})`, "iu")
    : null;
  return (sentence: string) => {
    const match = pattern?.exec(sentence);
    return match
      ? { text: match[0], index: match.index, form: forms.get(wordKey(match[0])) ?? "base" }
      : undefined;
  };
}
