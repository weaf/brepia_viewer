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
  "pumpa 2": "Pumpkin 2",
  bighero: "Big Hero",
  "big hero megabot": "Big Hero Megabot",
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
  return words.map((word) => titleWord(word.toLocaleLowerCase() === word ? word : word)).join(" ");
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
  const otherWords = wordsOf(`${model.category} ${model.path}`);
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

const PURPOSE_RULES: [RegExp, string][] = [
  [/sign|nameplate|message/i, "A sign you can put your own words on"],
  [/key ?ring|keychain/i, "A key ring to personalize"],
  [/box|låda|case|casing/i, "A box or case to size for your things"],
  [/ball|budd/i, "Round character figures to mix and match"],
  [/lamp|light|tealight/i, "A lamp or light holder"],
  [/pot|planter|vase/i, "A pot or vase for plants"],
  [/bracket|holder|mount|elfa/i, "A practical bracket or holder"],
  [/link|chain/i, "Links you can connect into a chain"],
  [/snowflake|christmas|pumpkin|halloween/i, "A seasonal decoration"],
  [/robot|hero|figure/i, "A figure to pose and print"],
  [/spring|dovetail|joint/i, "A mechanical part to fit and test"],
];

/** One-line purpose for gallery cards; derived from the name, never invented specs. */
export function modelPurpose(model: { name: string; category: string }): string {
  const text = `${model.name} ${model.category}`;
  return PURPOSE_RULES.find(([pattern]) => pattern.test(text))?.[1]
    ?? "A customizable model — open it to see the options";
}

/** Printables-style "what you can change", from name/category signals only. */
export function modelWhatYouCanChange(model: { name: string; category: string }): string {
  const text = `${model.name} ${model.category}`;
  if (/sign|message|name/i.test(text)) return "You can change: the words, size and colors";
  if (/box|case|låda/i.test(text)) return "You can change: size, walls and lid options";
  if (/ball|figure|robot/i.test(text)) return "You can change: character, colors and size";
  return "You can change: size and the model's options";
}

/** Models a first-time visitor can succeed with quickly. */
export const GOOD_FIRST_MODEL_PATTERNS = [
  /themed.?sign/i, /message.?sign/i, /key.?ring/i, /snowflake/i, /ball.?budd/i,
];

export function isGoodFirstModel(model: { name: string; path: string }): boolean {
  return GOOD_FIRST_MODEL_PATTERNS.some((pattern) => pattern.test(`${model.name} ${model.path}`));
}
