/**
 * Beginner-friendly presentation helpers for the gallery: readable display
 * names (file names stay untouched), word-boundary search ranking so a
 * search for "sign" finds signs instead of everything containing "design",
 * and a plain category derived from the catalog folder.
 */

const DISPLAY_NAME_FIXES: Record<string, string> = {
  baloon: "Balloon",
  kropp4: "Body 4",
  "haloween box": "Halloween Box",
  "haloween pumpkin": "Halloween Pumpkin",
  "bighero megabot": "Big Hero Megabot",
  "låda v4": "Box V4",
  "elfa shelf bracket 8 7": "Elfa Shelf Bracket",
  isolator: "Cable Isolator",
  "body 4": "Figure Body",
  "pumpkin 2": "Halloween Pumpkin",
  "pumpa 2": "Pumpkin 2",
  bighero: "Big Hero",
  "big hero megabot": "Big Hero Megabot",
};

/** Spelling fixes applied per word, so folder names like
 * "Haloween_pumpkin" display as "Halloween Pumpkin" too. */
const WORD_FIXES: Record<string, string> = {
  haloween: "Halloween",
  pumpa: "Pumpkin",
  baloon: "Balloon",
};

function titleWord(word: string): string {
  if (!word) return word;
  // Keep words that already carry capitals or digits (e.g. "U1", "3D").
  if (/[A-Z0-9]/.test(word.slice(1))) return word;
  return word.charAt(0).toUpperCase() + word.slice(1).toLocaleLowerCase();
}

/** "themed sign" -> "Themed sign"; "baloon" -> "Balloon". Display only. */
export function modelDisplayName(name: string): string {
  const fixed = DISPLAY_NAME_FIXES[name.trim().toLocaleLowerCase()];
  if (fixed) return fixed;
  const words = name.replace(/[_-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return name;
  return words
    .map((word) => WORD_FIXES[word.toLocaleLowerCase()] ?? titleWord(word))
    .join(" ");
}

/** Category shown on cards: the folder part of the catalog category. */
export function modelCategoryLabel(category: string): string {
  const parts = category.split("/").map((part) => part.trim()).filter(Boolean);
  const folder = parts.length > 1 ? parts[parts.length - 1] : parts[0] ?? "";
  return modelDisplayName(folder);
}

function wordsOf(text: string): string[] {
  return text.toLocaleLowerCase().split(/[^a-z0-9åäö]+/i).filter(Boolean);
}

/**
 * Rank a model against a search query. Whole-word matches in the name rank
 * highest, then word-prefix matches, then category/path words. A plain
 * substring inside a longer word (sign inside design) does not match at
 * all, so object searches stay about the object.
 */
export function modelSearchScore(
  model: { name: string; category: string; path: string },
  query: string,
): number {
  const tokens = wordsOf(query);
  if (!tokens.length) return 0;
  const nameWords = wordsOf(`${model.name} ${modelDisplayName(model.name)}`);
  // Include the corrected display category so "halloween" finds the
  // model whose folder is spelled "Haloween_pumpkin".
  const otherWords = wordsOf(
    `${model.category} ${modelCategoryLabel(model.category)} ${model.path}`,
  );
  let score = 0;
  for (const token of tokens) {
    if (nameWords.includes(token)) score += 10;
    else if (nameWords.some((word) => word.startsWith(token))) score += 6;
    else if (otherWords.includes(token)) score += 4;
    else if (otherWords.some((word) => word.startsWith(token))) score += 2;
    else return -1;
  }
  return score;
}

export function modelMatchesSearch(
  model: { name: string; category: string; path: string },
  query: string,
): boolean {
  return !query.trim() || modelSearchScore(model, query) >= 0;
}

/** Beta/experimental entries stay behind an explicit gallery filter. */
export function isBetaOrExperimental(model: { name: string; category: string; path: string }): boolean {
  return /\b(beta|experimental|experiment|test|backup|bak)\b/i.test(
    `${model.name} ${model.category} ${model.path}`.replace(/[_\-.]+/g, " "),
  );
}

/**
 * Purpose rules match whole words from the model name and its folder
 * category only. Substring matching against the full category put the
 * sign description on every card, because every category starts with
 * the repository label "Parametric designs" — and "designs" contains
 * "sign". Whole words keep each description about its own model.
 */
const PURPOSE_RULES: [string[], string][] = [
  [["sign", "nameplate", "message"], "A sign you can put your own words on"],
  [["key", "keyring", "keychain"], "A key ring to personalize"],
  [["box", "låda", "case", "casing"], "A box or case to size for your things"],
  [["ball", "buddies", "buddy"], "Round character figures to mix and match"],
  [["lamp", "light", "tealight"], "A lamp or light holder"],
  [["pot", "planter", "vase"], "A pot or vase for plants"],
  [["bracket", "holder", "mount", "elfa"], "A practical bracket or holder"],
  [["link", "chain"], "Links you can connect into a chain"],
  [["snowflake", "christmas", "pumpkin", "halloween", "haloween", "pumpa"], "A seasonal decoration"],
  [["robot", "hero", "figure", "snake", "orm"], "A figure to pose and print"],
  [["balloon", "baloon"], "A balloon shape to size and color"],
  [["spring", "dovetail", "joint", "isolator"], "A mechanical part to fit and test"],
];

/** Words that describe the model itself: name plus folder, never the
 * repository label that prefixes every category. */
function modelWords(model: { name: string; category: string }): Set<string> {
  return new Set(
    wordsOf(`${model.name} ${modelDisplayName(model.name)} ${modelCategoryLabel(model.category)}`),
  );
}

/** One-line purpose for gallery cards; derived from the name, never invented specs. */
export function modelPurpose(model: { name: string; category: string }): string {
  const words = modelWords(model);
  return PURPOSE_RULES.find(([keywords]) => keywords.some((word) => words.has(word)))?.[1]
    ?? "A customizable model — open it to see the options";
}

/** Printables-style "what you can change", from name/category signals only. */
export function modelWhatYouCanChange(model: { name: string; category: string }): string {
  const words = modelWords(model);
  const has = (...keywords: string[]) => keywords.some((word) => words.has(word));
  if (has("sign", "message", "nameplate")) return "You can change: the words, size and colors";
  if (has("box", "case", "casing", "låda")) return "You can change: size, walls and lid options";
  if (has("ball", "buddies", "figure", "robot", "hero", "body")) return "You can change: character, colors and size";
  if (has("key", "keyring", "keychain")) return "You can change: the text, size and colors";
  if (has("bracket", "holder", "mount", "elfa", "isolator", "casing")) return "You can change: size and fit";
  if (has("lamp", "light", "pot", "planter", "vase")) return "You can change: size, shape and colors";
  if (has("snowflake", "pumpkin", "halloween", "haloween", "balloon", "baloon")) return "You can change: size and colors";
  if (has("link", "chain", "spring", "dovetail", "joint")) return "You can change: size and count";
  return "You can change: size, colors and details";
}

/** Models a first-time visitor can succeed with quickly. */
export const GOOD_FIRST_MODEL_PATTERNS = [
  /themed.?sign/i, /message.?sign/i, /key.?ring/i, /snowflake/i, /ball.?budd/i,
];

export function isGoodFirstModel(model: { name: string; path: string }): boolean {
  return GOOD_FIRST_MODEL_PATTERNS.some((pattern) => pattern.test(`${model.name} ${model.path}`));
}

/** Intent-based gallery category, derived only from name/folder words
 * that clearly signal the use; otherwise "More models". */
export function modelIntentCategory(model: { name: string; category: string }): string {
  const words = modelWords(model);
  const has = (...keywords: string[]) => keywords.some((word) => words.has(word));
  if (has("sign", "message", "nameplate", "key", "keyring", "keychain")) return "Signs & name tags";
  if (has("bracket", "holder", "mount", "elfa", "isolator", "casing", "box", "case", "låda", "link", "chain", "spring", "dovetail", "joint")) return "Practical parts";
  if (has("ball", "buddies", "figure", "robot", "hero", "snake", "orm", "body")) return "Figures & toys";
  if (has("lamp", "light", "pot", "planter", "vase", "snowflake", "pumpkin", "halloween", "haloween", "balloon", "baloon")) return "Home & seasonal";
  return "More models";
}
