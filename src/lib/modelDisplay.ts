/**
 * Beginner-friendly presentation helpers for the gallery: readable display
 * names (file names stay untouched), word-boundary search ranking so a
 * search for "sign" finds signs instead of everything containing "design",
 * and a plain category derived from the catalog folder.
 */

const DISPLAY_NAME_FIXES: Record<string, string> = {
  baloon: "Balloon",
  kropp4: "Body 4",
  "haloween box": "Halloween box",
  "låda v4": "Box V4",
  "pumpa 2": "Pumpkin 2",
  bighero: "Big Hero",
  "big hero megabot": "Big Hero Megabot",
};

function titleWord(word: string): string {
  if (!word) return word;
  // Keep words that already carry capitals or digits (e.g. "U1", "3D").
  if (/[A-Z0-9]/.test(word.slice(1))) return word;
  return word.charAt(0).toUpperCase() + word.slice(1);
}

/** "themed sign" -> "Themed sign"; "baloon" -> "Balloon". Display only. */
export function modelDisplayName(name: string): string {
  const fixed = DISPLAY_NAME_FIXES[name.trim().toLocaleLowerCase()];
  if (fixed) return fixed;
  const words = name.replace(/[_-]+/g, " ").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return name;
  return words.map((word, index) => (index === 0 ? titleWord(word) : word)).join(" ");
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
