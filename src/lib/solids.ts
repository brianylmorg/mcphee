import { childcareMenuDish } from "./childcare-menu";

/**
 * Solids: meals a baby eats, stored as `activities` rows of type "solids".
 * details is a SolidsDetails JSON object. Foods are catalogue ids where the
 * name matched the catalogue, else a lower-case custom name.
 *
 * "Offered = tried": every logged meal counts as one exposure for each food,
 * whatever amount was eaten. Mixed dishes count only the foods they name
 * ("oatmeal with fruits" counts oats).
 */

export const SOLIDS_TYPE = "solids";

export const SOLIDS_MEALS = ["breakfast", "lunch", "tea", "dinner", "snack"] as const;
export type SolidsMeal = (typeof SOLIDS_MEALS)[number];
export const SOLIDS_MEAL_LABELS: Record<SolidsMeal, string> = {
  breakfast: "Breakfast", lunch: "Lunch", tea: "Tea", dinner: "Dinner", snack: "Snack",
};

export const SOLIDS_TEXTURES = ["puree", "mashed", "finger", "mixed"] as const;
export type SolidsTexture = (typeof SOLIDS_TEXTURES)[number];
export const SOLIDS_TEXTURE_LABELS: Record<SolidsTexture, string> = {
  puree: "Puree", mashed: "Mashed", finger: "Finger food", mixed: "Mixed",
};

export const SOLIDS_AMOUNTS = ["taste", "some", "half", "most", "all"] as const;
export type SolidsAmount = (typeof SOLIDS_AMOUNTS)[number];
export const SOLIDS_AMOUNT_LABELS: Record<SolidsAmount, string> = {
  taste: "Taste", some: "Some", half: "About half", most: "Most", all: "All",
};

export const SOLIDS_RESPONSES = ["loved", "ok", "refused", "gagged"] as const;
export type SolidsResponse = (typeof SOLIDS_RESPONSES)[number];
export const SOLIDS_RESPONSE_LABELS: Record<SolidsResponse, string> = {
  loved: "Loved it", ok: "OK", refused: "Refused", gagged: "Gagged",
};

export const SOLIDS_REACTIONS = ["rash", "hives", "vomiting", "swelling", "other"] as const;
export type SolidsReaction = (typeof SOLIDS_REACTIONS)[number];
export const SOLIDS_REACTION_LABELS: Record<SolidsReaction, string> = {
  rash: "Rash", hives: "Hives", vomiting: "Vomiting", swelling: "Swelling", other: "Other",
};

export type SolidsDetails = {
  meal?: SolidsMeal;
  /** Catalogue ids or lower-case custom food names, unique. */
  foods: string[];
  /** The dish as written, e.g. "carrot, fish & spinach soup". */
  dish?: string;
  texture?: SolidsTexture;
  amount?: SolidsAmount;
  /** Childcare servings, e.g. 0.25. */
  servings?: number;
  response?: SolidsResponse;
  reactions?: SolidsReaction[];
  notes?: string;
  source?: "childcare" | "home";
  /** Original childcare import text, kept so re-imports are seen as duplicates. */
  importText?: string;
};

export type FoodGroup = "fruit" | "vegetable" | "grain" | "protein" | "dairy" | "other";
export const FOOD_GROUPS: FoodGroup[] = ["fruit", "vegetable", "grain", "protein", "dairy", "other"];
export const FOOD_GROUP_LABELS: Record<FoodGroup, string> = {
  fruit: "Fruit", vegetable: "Vegetables", grain: "Grains", protein: "Protein", dairy: "Dairy", other: "Other",
};

export const ALLERGENS = ["egg", "peanut", "dairy", "wheat", "soy", "fish", "shellfish", "sesame", "treenut"] as const;
export type Allergen = (typeof ALLERGENS)[number];
export const ALLERGEN_LABELS: Record<Allergen, string> = {
  egg: "Egg", peanut: "Peanut", dairy: "Dairy", wheat: "Wheat", soy: "Soy", fish: "Fish",
  shellfish: "Shellfish", sesame: "Sesame", treenut: "Tree nuts",
};

export type CatalogueFood = {
  id: string;
  name: string;
  group: FoodGroup;
  allergen?: Allergen;
  iron?: boolean;
  /** Other words that mean this food, singular, lower case. */
  aliases?: string[];
};

type Row = [id: string, name: string, group: FoodGroup, extra?: { allergen?: Allergen; iron?: boolean; aliases?: string[] }];

const ROWS: Row[] = [
  // Fruit
  ["apple", "Apple", "fruit"], ["pear", "Pear", "fruit"], ["banana", "Banana", "fruit"],
  ["avocado", "Avocado", "fruit"], ["mango", "Mango", "fruit"], ["papaya", "Papaya", "fruit"],
  ["honeydew", "Honeydew", "fruit"], ["watermelon", "Watermelon", "fruit"],
  ["rockmelon", "Rockmelon", "fruit", { aliases: ["cantaloupe"] }], ["orange", "Orange", "fruit", { aliases: ["mandarin"] }],
  ["strawberry", "Strawberry", "fruit", { aliases: ["strawberries"] }], ["blueberry", "Blueberry", "fruit", { aliases: ["blueberries"] }],
  ["raspberry", "Raspberry", "fruit", { aliases: ["raspberries"] }], ["kiwi", "Kiwi", "fruit"],
  ["peach", "Peach", "fruit"], ["plum", "Plum", "fruit"], ["prune", "Prune", "fruit"],
  ["grape", "Grape", "fruit"], ["dragonfruit", "Dragon fruit", "fruit", { aliases: ["dragon fruit"] }],
  ["pineapple", "Pineapple", "fruit"], ["guava", "Guava", "fruit"], ["persimmon", "Persimmon", "fruit"],
  ["fig", "Fig", "fruit"], ["date", "Date", "fruit"], ["cherry", "Cherry", "fruit", { aliases: ["cherries"] }],
  ["apricot", "Apricot", "fruit"], ["lychee", "Lychee", "fruit"], ["longan", "Longan", "fruit"],
  ["jackfruit", "Jackfruit", "fruit"], ["durian", "Durian", "fruit"],
  // Vegetables
  ["sweetpotato", "Sweet potato", "vegetable", { aliases: ["sweet potato", "sweet potatoes"] }],
  ["potato", "Potato", "vegetable", { aliases: ["potatoes"] }],
  ["carrot", "Carrot", "vegetable"], ["pumpkin", "Pumpkin", "vegetable", { aliases: ["squash", "butternut"] }],
  ["spinach", "Spinach", "vegetable"], ["broccoli", "Broccoli", "vegetable"], ["cauliflower", "Cauliflower", "vegetable"],
  ["peas", "Peas", "vegetable", { aliases: ["pea", "green pea", "green peas"] }],
  ["greenbeans", "Green beans", "vegetable", { aliases: ["green bean", "french bean", "french beans"] }],
  ["zucchini", "Zucchini", "vegetable", { aliases: ["courgette"] }], ["cucumber", "Cucumber", "vegetable"],
  ["tomato", "Tomato", "vegetable", { aliases: ["tomatoes"] }], ["corn", "Corn", "vegetable", { aliases: ["sweetcorn", "sweet corn"] }],
  ["beetroot", "Beetroot", "vegetable", { aliases: ["beet"] }], ["cabbage", "Cabbage", "vegetable", { aliases: ["napa cabbage", "wombok"] }],
  ["bokchoy", "Bok choy", "vegetable", { aliases: ["bok choy", "pak choy", "xiao bai cai", "baby bok choy"] }],
  ["choysum", "Chye sim", "vegetable", { aliases: ["chye sim", "choy sum", "cai xin"] }],
  ["kailan", "Kai lan", "vegetable", { aliases: ["kai lan", "gai lan", "chinese broccoli"] }],
  ["kale", "Kale", "vegetable"], ["asparagus", "Asparagus", "vegetable"], ["eggplant", "Eggplant", "vegetable", { aliases: ["brinjal", "aubergine"] }],
  ["capsicum", "Capsicum", "vegetable", { aliases: ["bell pepper"] }], ["mushroom", "Mushroom", "vegetable"],
  ["onion", "Onion", "vegetable"], ["leek", "Leek", "vegetable"], ["celery", "Celery", "vegetable"],
  ["okra", "Okra", "vegetable", { aliases: ["lady finger", "ladies finger"] }], ["lotusroot", "Lotus root", "vegetable", { aliases: ["lotus root"] }],
  ["radish", "Radish", "vegetable", { aliases: ["daikon", "white radish", "carrot cake radish"] }],
  ["yam", "Yam", "vegetable", { aliases: ["taro"] }], ["chayote", "Chayote", "vegetable"],
  ["wintermelon", "Winter melon", "vegetable", { aliases: ["winter melon"] }],
  ["bittergourd", "Bitter gourd", "vegetable", { aliases: ["bitter gourd", "bitter melon"] }],
  ["seaweed", "Seaweed", "vegetable", { aliases: ["nori"] }],
  // Grains
  ["oats", "Oats", "grain", { aliases: ["oat", "oatmeal", "porridge oats"] }],
  ["brownrice", "Brown rice", "grain", { aliases: ["brown rice"] }],
  ["rice", "Rice", "grain", { aliases: ["white rice", "rice cereal", "rice cracker", "congee"] }],
  ["bread", "Bread", "grain", { allergen: "wheat", aliases: ["toast", "sandwich"] }],
  ["pasta", "Pasta", "grain", { allergen: "wheat", aliases: ["macaroni", "spaghetti"] }],
  ["noodles", "Noodles", "grain", { allergen: "wheat", aliases: ["noodle", "mee sua", "mee"] }],
  ["wheat", "Wheat", "grain", { allergen: "wheat", aliases: ["flour", "wheat cereal"] }],
  ["pancake", "Pancake", "grain", { allergen: "wheat" }],
  ["quinoa", "Quinoa", "grain"], ["barley", "Barley", "grain"], ["millet", "Millet", "grain"],
  ["couscous", "Couscous", "grain", { allergen: "wheat" }],
  ["infantcereal", "Infant cereal", "grain", { iron: true, aliases: ["infant cereal", "baby cereal"] }],
  // Protein
  ["egg", "Egg", "protein", { allergen: "egg", iron: true, aliases: ["eggs", "egg yolk", "omelette", "scrambled egg"] }],
  ["chicken", "Chicken", "protein", { iron: true }], ["beef", "Beef", "protein", { iron: true }],
  ["pork", "Pork", "protein", { iron: true }], ["lamb", "Lamb", "protein", { iron: true, aliases: ["mutton"] }],
  ["duck", "Duck", "protein", { iron: true }], ["liver", "Liver", "protein", { iron: true }],
  ["fish", "Fish", "protein", { allergen: "fish", iron: true }],
  ["salmon", "Salmon", "protein", { allergen: "fish", iron: true }], ["cod", "Cod", "protein", { allergen: "fish", iron: true }],
  ["seabass", "Sea bass", "protein", { allergen: "fish", iron: true, aliases: ["sea bass", "barramundi"] }],
  ["threadfin", "Threadfin", "protein", { allergen: "fish", iron: true, aliases: ["ngoh hur", "kurau"] }],
  ["sardine", "Sardine", "protein", { allergen: "fish", iron: true }], ["tuna", "Tuna", "protein", { allergen: "fish", iron: true }],
  ["anchovy", "Anchovy", "protein", { allergen: "fish", iron: true, aliases: ["ikan bilis", "anchovies"] }],
  ["prawn", "Prawn", "protein", { allergen: "shellfish", iron: true, aliases: ["shrimp"] }],
  ["scallop", "Scallop", "protein", { allergen: "shellfish", iron: true }],
  ["crab", "Crab", "protein", { allergen: "shellfish", iron: true }], ["clam", "Clam", "protein", { allergen: "shellfish", iron: true, aliases: ["lala"] }],
  ["tofu", "Tofu", "protein", { allergen: "soy", iron: true, aliases: ["bean curd", "beancurd", "taukwa", "tau kwa"] }],
  ["soymilk", "Soy milk", "protein", { allergen: "soy", aliases: ["soy milk", "soya milk", "soybean milk"] }],
  ["edamame", "Edamame", "protein", { allergen: "soy", iron: true }],
  ["lentils", "Lentils", "protein", { iron: true, aliases: ["lentil", "dhal", "dal"] }],
  ["chickpeas", "Chickpeas", "protein", { iron: true, aliases: ["chickpea", "hummus"] }],
  ["blackbeans", "Black beans", "protein", { iron: true, aliases: ["black bean"] }],
  ["redbeans", "Red beans", "protein", { iron: true, aliases: ["red bean", "adzuki"] }],
  ["mungbeans", "Mung beans", "protein", { iron: true, aliases: ["mung bean", "green bean soup"] }],
  ["peanut", "Peanut", "protein", { allergen: "peanut", aliases: ["peanut butter", "peanuts"] }],
  ["almond", "Almond", "protein", { allergen: "treenut", aliases: ["almonds", "almond butter"] }],
  ["cashew", "Cashew", "protein", { allergen: "treenut", aliases: ["cashews"] }],
  ["walnut", "Walnut", "protein", { allergen: "treenut", aliases: ["walnuts"] }],
  ["sesame", "Sesame", "protein", { allergen: "sesame", aliases: ["tahini", "sesame oil"] }],
  // Dairy
  ["yogurt", "Yogurt", "dairy", { allergen: "dairy", aliases: ["yoghurt"] }],
  ["cheese", "Cheese", "dairy", { allergen: "dairy" }], ["butter", "Butter", "dairy", { allergen: "dairy" }],
  ["cowsmilk", "Cow's milk", "dairy", { allergen: "dairy", aliases: ["cow's milk", "cows milk", "whole milk"] }],
  // Other
  ["wolfberry", "Wolfberries", "other", { aliases: ["wolfberries", "goji", "goji berry", "goji berries"] }],
  ["olive oil", "Olive oil", "other"], ["coconut", "Coconut", "other"],
  ["ginger", "Ginger", "other"], ["garlic", "Garlic", "other"], ["cinnamon", "Cinnamon", "other"],
];

export const FOOD_CATALOGUE: CatalogueFood[] = ROWS.map(([id, name, group, extra]) => ({ id, name, group, ...extra }));
const FOOD_BY_ID = new Map(FOOD_CATALOGUE.map((food) => [food.id, food]));

export function catalogueFood(id: string): CatalogueFood | undefined {
  return FOOD_BY_ID.get(id);
}

export function foodName(id: string): string {
  const food = FOOD_BY_ID.get(id);
  if (food) return food.name;
  return id.charAt(0).toUpperCase() + id.slice(1);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Longest terms first, so "sweet potato" wins over "potato" and "brown rice" over "rice". */
const MATCH_TERMS: Array<{ id: string; re: RegExp; length: number }> = FOOD_CATALOGUE
  .flatMap((food) => [food.name.toLowerCase(), ...(food.aliases ?? [])].map((term) => ({ id: food.id, term })))
  .sort((a, b) => b.term.length - a.term.length)
  .map(({ id, term }) => ({ id, length: term.length, re: new RegExp(`(^|[^a-z'])${escapeRegExp(term)}(?:e?s)?(?=$|[^a-z])`, "g") }));

/** Catalogue foods named in free text, in order of first appearance. */
export function matchFoods(text: string): string[] {
  let remaining = ` ${text.toLowerCase()} `;
  const found: Array<{ id: string; at: number }> = [];
  for (const { id, re } of MATCH_TERMS) {
    re.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = re.exec(remaining)) !== null) {
      const start = match.index + match[1].length;
      const end = match.index + match[0].length;
      if (!found.some((item) => item.id === id)) found.push({ id, at: start });
      remaining = remaining.slice(0, start) + " ".repeat(end - start) + remaining.slice(end);
      re.lastIndex = end;
    }
  }
  return found.sort((a, b) => a.at - b.at).map((item) => item.id);
}

/** Normalize one typed food: a catalogue id if it matches exactly, else a trimmed lower-case name. */
export function normalizeFood(value: string): string {
  const clean = value.trim().toLowerCase().replace(/\s+/g, " ");
  if (!clean) return "";
  if (FOOD_BY_ID.has(clean)) return clean;
  const exact = FOOD_CATALOGUE.find((food) => food.name.toLowerCase() === clean || (food.aliases ?? []).includes(clean));
  return exact ? exact.id : clean.slice(0, 40);
}

/** Meal from the SGT time of day, for entries that don't say. */
export function mealForTime(timestamp: number): SolidsMeal {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(new Date(timestamp));
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  const minute = Number(parts.find((p) => p.type === "minute")?.value ?? 0);
  const minutes = hour * 60 + minute;
  if (minutes < 10 * 60 + 30) return "breakfast";
  if (minutes < 13 * 60 + 30) return "lunch";
  if (minutes < 16 * 60 + 30) return "tea";
  return "dinner";
}

function textureFromText(text: string): SolidsTexture | undefined {
  if (/\bblw\b|finger/i.test(text)) return "finger";
  if (/pur[eé]e/i.test(text)) return "puree";
  if (/mash/i.test(text)) return "mashed";
  return undefined;
}

/**
 * Read an older solids note ("Solids: Lunch, 1 Serving - carrot puree. Remarks: 5 spoonful",
 * "Solids - sweet potato cereal", "BLW half banana") into SolidsDetails.
 * Returns null when the text is not about solids.
 */
export function parseSolidsNote(text: string, startedAt: number): SolidsDetails | null {
  const raw = text.trim();
  const isSolids = /^\s*solids?\b/i.test(raw);
  const isBlw = /^\s*blw\b/i.test(raw);
  if (!isSolids && !isBlw) return null;
  let body = raw.replace(/^\s*(solids?|blw)\s*[:\-–]?[\s.:\-–]*/i, "").trim();

  let notes: string | undefined;
  const remarks = body.match(/\.?\s*remarks?\s*:\s*(.*)$/i);
  if (remarks) {
    notes = remarks[1].trim() || undefined;
    body = body.slice(0, remarks.index).trim();
  }

  const details: SolidsDetails = { foods: [] };
  const childcare = body.match(/^(breakfast|lunch|tea(?:\s*break)?|dinner|snack)\s*,\s*([\d.\/]+)\s*servings?\b\s*(.*)$/i);
  if (childcare) {
    const mealWord = childcare[1].toLowerCase();
    details.meal = mealWord.startsWith("tea") ? "tea" : (mealWord as SolidsMeal);
    const servings = childcare[2].includes("/")
      ? Number(childcare[2].split("/")[0]) / Number(childcare[2].split("/")[1])
      : Number(childcare[2]);
    if (Number.isFinite(servings) && servings > 0) details.servings = servings;
    details.source = "childcare";
    details.importText = raw;
    // A dish follows a dash; anything else after the serving is OCR noise.
    const dish = childcare[3].match(/^\s*[-–]\s*(.+)$/)?.[1].trim() ?? "";
    if (dish) details.dish = dish;
  } else {
    details.meal = mealForTime(startedAt);
    details.source = "home";
    if (body) details.dish = body.replace(/[.\s]+$/, "");
  }

  if (details.dish) {
    details.foods = matchFoods(details.dish);
    details.texture = textureFromText(details.dish);
  }
  if (isBlw) {
    details.texture = "finger";
    if (!notes && details.dish) notes = details.dish;
  }
  if (notes) details.notes = notes.slice(0, 500);
  return details;
}

function isOneOf<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === "string" && (list as readonly string[]).includes(value);
}

/** Clean untrusted details into SolidsDetails, or return an error message. */
export function sanitizeSolidsDetails(input: Record<string, unknown>): { details: SolidsDetails } | { error: string } {
  const foodsIn = Array.isArray(input.foods) ? input.foods : [];
  if (foodsIn.length > 30) return { error: "Too many foods" };
  const foods = [...new Set(foodsIn.filter((f): f is string => typeof f === "string").map(normalizeFood).filter(Boolean))];
  const details: SolidsDetails = { foods };
  if (input.meal != null && input.meal !== "") {
    if (!isOneOf(SOLIDS_MEALS, input.meal)) return { error: "Invalid meal" };
    details.meal = input.meal;
  }
  if (input.texture != null && input.texture !== "") {
    if (!isOneOf(SOLIDS_TEXTURES, input.texture)) return { error: "Invalid texture" };
    details.texture = input.texture;
  }
  if (input.amount != null && input.amount !== "") {
    if (!isOneOf(SOLIDS_AMOUNTS, input.amount)) return { error: "Invalid amount" };
    details.amount = input.amount;
  }
  if (input.response != null && input.response !== "") {
    if (!isOneOf(SOLIDS_RESPONSES, input.response)) return { error: "Invalid response" };
    details.response = input.response;
  }
  if (input.reactions != null) {
    if (!Array.isArray(input.reactions) || !input.reactions.every((r) => isOneOf(SOLIDS_REACTIONS, r))) {
      return { error: "Invalid reaction" };
    }
    if (input.reactions.length) details.reactions = [...new Set(input.reactions as SolidsReaction[])];
  }
  if (input.servings != null && input.servings !== "") {
    const servings = Number(input.servings);
    if (!Number.isFinite(servings) || servings <= 0 || servings > 10) return { error: "Invalid servings" };
    details.servings = servings;
  }
  for (const key of ["dish", "notes", "importText"] as const) {
    const value = input[key];
    if (value == null || value === "") continue;
    if (typeof value !== "string") return { error: `Invalid ${key}` };
    if (value.length > 500) return { error: "Notes must be 500 characters or fewer" };
    if (value.trim()) details[key] = value.trim();
  }
  if (input.source === "childcare" || input.source === "home") details.source = input.source;
  if (!details.foods.length && !details.dish && !details.notes && !details.meal) {
    return { error: "Add at least one food" };
  }
  return { details };
}

export function readSolidsDetails(details: unknown): SolidsDetails {
  const input = details && typeof details === "object" && !Array.isArray(details) ? details as Record<string, unknown> : {};
  const result = sanitizeSolidsDetails(input);
  return "details" in result ? result.details : { foods: [] };
}

export function formatServings(servings: number): string {
  const fractions: Record<string, string> = { "0.25": "¼", "0.5": "½", "0.75": "¾" };
  const key = String(servings);
  if (fractions[key]) return `${fractions[key]} serving`;
  return `${servings} serving${servings === 1 ? "" : "s"}`;
}

/** One-line diary summary: title, foods/dish line, quantity. */
export function solidsDisplay(details: SolidsDetails): { title: string; subcategory: string; quantity: string } {
  const title = details.meal ? `Solids · ${SOLIDS_MEAL_LABELS[details.meal]}` : "Solids";
  const what = details.dish || details.foods.map(foodName).join(", ") || (details.source === "childcare" ? "Food not named" : "");
  const extras = [
    details.response ? SOLIDS_RESPONSE_LABELS[details.response] : "",
    details.reactions?.length ? `Reaction: ${details.reactions.map((r) => SOLIDS_REACTION_LABELS[r]).join(", ")}` : "",
  ].filter(Boolean);
  const quantity = details.amount ? SOLIDS_AMOUNT_LABELS[details.amount] : details.servings ? formatServings(details.servings) : "";
  return { title, subcategory: [what, ...extras].filter(Boolean).join(" · "), quantity };
}

export type SolidsEntry = { id: string; startedAt: number; details: SolidsDetails };

export type FoodStage = "new" | "tasted" | "learning" | "regular";
export const FOOD_STAGE_LABELS: Record<FoodStage, string> = {
  new: "New", tasted: "Tasted", learning: "Learning", regular: "Regular",
};

export type FoodProgress = {
  id: string;
  name: string;
  group: FoodGroup;
  allergen?: Allergen;
  iron: boolean;
  custom: boolean;
  offers: number;
  refusals: number;
  reactions: number;
  firstAt: number | null;
  lastAt: number | null;
  stage: FoodStage;
};

function stageFor(offers: number, refusals: number): FoodStage {
  if (offers === 0) return "new";
  if (offers === 1) return "tasted";
  // Regular means offered 5+ times and eaten more often than refused.
  if (offers >= 5 && refusals * 2 < offers) return "regular";
  return "learning";
}

/** Every catalogue food plus any custom food logged, with exposure counts. */
export function foodProgress(entries: SolidsEntry[]): FoodProgress[] {
  const stats = new Map<string, { offers: number; refusals: number; reactions: number; firstAt: number; lastAt: number }>();
  for (const entry of entries) {
    for (const id of new Set(entry.details.foods)) {
      const current = stats.get(id) ?? { offers: 0, refusals: 0, reactions: 0, firstAt: entry.startedAt, lastAt: entry.startedAt };
      current.offers += 1;
      if (entry.details.response === "refused") current.refusals += 1;
      if (entry.details.reactions?.length) current.reactions += 1;
      current.firstAt = Math.min(current.firstAt, entry.startedAt);
      current.lastAt = Math.max(current.lastAt, entry.startedAt);
      stats.set(id, current);
    }
  }
  const customIds = [...stats.keys()].filter((id) => !FOOD_BY_ID.has(id)).sort();
  const rows: FoodProgress[] = [];
  for (const food of FOOD_CATALOGUE) {
    const s = stats.get(food.id);
    rows.push({
      id: food.id, name: food.name, group: food.group, allergen: food.allergen, iron: Boolean(food.iron), custom: false,
      offers: s?.offers ?? 0, refusals: s?.refusals ?? 0, reactions: s?.reactions ?? 0,
      firstAt: s?.firstAt ?? null, lastAt: s?.lastAt ?? null, stage: stageFor(s?.offers ?? 0, s?.refusals ?? 0),
    });
  }
  for (const id of customIds) {
    const s = stats.get(id)!;
    rows.push({
      id, name: foodName(id), group: "other", iron: false, custom: true,
      offers: s.offers, refusals: s.refusals, reactions: s.reactions, firstAt: s.firstAt, lastAt: s.lastAt,
      stage: stageFor(s.offers, s.refusals),
    });
  }
  return rows;
}

export const ALLERGEN_KEEP_IN_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;

export type AllergenProgress = {
  allergen: Allergen;
  label: string;
  firstAt: number | null;
  lastAt: number | null;
  exposures: number;
  reaction: boolean;
  /** Introduced, no reaction, and not given for ALLERGEN_KEEP_IN_DAYS. */
  keepInDue: boolean;
};

export function allergenProgress(entries: SolidsEntry[], now: number): AllergenProgress[] {
  return ALLERGENS.map((allergen) => {
    const hits = entries.filter((entry) => entry.details.foods.some((id) => FOOD_BY_ID.get(id)?.allergen === allergen));
    const times = hits.map((entry) => entry.startedAt);
    const lastAt = times.length ? Math.max(...times) : null;
    const reaction = hits.some((entry) => Boolean(entry.details.reactions?.length));
    return {
      allergen,
      label: ALLERGEN_LABELS[allergen],
      firstAt: times.length ? Math.min(...times) : null,
      lastAt,
      exposures: hits.length,
      reaction,
      keepInDue: lastAt != null && !reaction && now - lastAt > ALLERGEN_KEEP_IN_DAYS * DAY_MS,
    };
  });
}

export function hasIronFood(details: SolidsDetails): boolean {
  return details.foods.some((id) => FOOD_BY_ID.get(id)?.iron);
}

export type SolidsDaySummary = {
  entries: SolidsEntry[];
  meals: Array<{ meal: SolidsMeal; entries: SolidsEntry[] }>;
  ironMeals: number;
  newFoods: string[];
};

/**
 * One SGT day. `dayStart` is SGT midnight in epoch ms. New foods are foods
 * whose first-ever exposure falls on this day.
 */
export function solidsDaySummary(all: SolidsEntry[], dayStart: number): SolidsDaySummary {
  const dayEnd = dayStart + DAY_MS;
  const entries = all.filter((e) => e.startedAt >= dayStart && e.startedAt < dayEnd).sort((a, b) => a.startedAt - b.startedAt);
  const meals = SOLIDS_MEALS
    .map((meal) => ({ meal, entries: entries.filter((e) => (e.details.meal ?? mealForTime(e.startedAt)) === meal) }))
    .filter((m) => m.entries.length > 0);
  const seenBefore = new Set(all.filter((e) => e.startedAt < dayStart).flatMap((e) => e.details.foods));
  const newFoods = [...new Set(entries.flatMap((e) => e.details.foods))].filter((id) => !seenBefore.has(id));
  return { entries, meals, ironMeals: entries.filter((e) => hasIronFood(e.details)).length, newFoods };
}

/** Foods most often logged, for the form's quick chips. */
export function frequentFoods(entries: SolidsEntry[], limit = 12): string[] {
  const counts = new Map<string, { count: number; lastAt: number }>();
  for (const entry of entries) {
    for (const id of entry.details.foods) {
      const current = counts.get(id) ?? { count: 0, lastAt: 0 };
      current.count += 1;
      current.lastAt = Math.max(current.lastAt, entry.startedAt);
      counts.set(id, current);
    }
  }
  return [...counts.entries()]
    .sort((a, b) => b[1].count - a[1].count || b[1].lastAt - a[1].lastAt)
    .slice(0, limit)
    .map(([id]) => id);
}

/** Age-based serving tip for finger food. */
export function servingTip(ageMonths: number | null): string | null {
  if (ageMonths == null) return null;
  if (ageMonths < 9) return "Soft strips about the length of a finger, easy to squash between two fingers.";
  if (ageMonths < 12) return "Pea-sized soft pieces for the pincer grip, plus some strips.";
  return "Small bite-sized pieces of family food, still soft.";
}

/**
 * Childcare imports stage solids as "Solids: …" notes for review. On commit
 * they are saved as solids rows; every other draft is saved unchanged.
 */
export function importedActivityToSave(draft: { type: string; startedAt: number; details: Record<string, unknown> }, birthDate: number | null = null): {
  type: string;
  details: Record<string, unknown>;
} {
  if (draft.type === "note" && typeof draft.details.notes === "string") {
    const solids = parseSolidsNote(draft.details.notes, draft.startedAt);
    if (solids) {
      const details = { ...solids, source: "childcare" as const, importText: draft.details.notes.trim() };
      if (!details.dish && details.meal) {
        const dish = childcareMenuDish(draft.startedAt, details.meal, birthDate);
        if (dish) {
          details.dish = dish;
          details.foods = matchFoods(dish);
          const texture = textureFromText(dish);
          if (texture) details.texture = texture;
        }
      }
      return { type: SOLIDS_TYPE, details };
    }
  }
  return { type: draft.type, details: draft.details };
}
