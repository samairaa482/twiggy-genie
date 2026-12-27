import type { Diet } from '../config.js';

const ALLERGEN_SYNONYMS: Record<string, string> = {
  peanut: 'peanut',
  peanuts: 'peanut',
  groundnut: 'peanut',
  groundnuts: 'peanut',
  mungfali: 'peanut',
  tree_nut: 'tree_nut',
  'tree nut': 'tree_nut',
  treenut: 'tree_nut',
  tree_nuts: 'tree_nut',
  'tree nuts': 'tree_nut',
  nut: 'tree_nut',
  nuts: 'tree_nut',
  cashew: 'tree_nut',
  cashews: 'tree_nut',
  almond: 'tree_nut',
  almonds: 'tree_nut',
  walnut: 'tree_nut',
  pistachio: 'tree_nut',
  dairy: 'dairy',
  milk: 'dairy',
  lactose: 'dairy',
  cheese: 'dairy',
  ghee: 'dairy',
  butter: 'dairy',
  cream: 'dairy',
  curd: 'dairy',
  gluten: 'gluten',
  wheat: 'gluten',
  barley: 'gluten',
  rye: 'gluten',
  maida: 'gluten',
  soy: 'soy',
  soya: 'soy',
  soybean: 'soy',
  soybeans: 'soy',
  tofu: 'soy',
  egg: 'egg',
  eggs: 'egg',
  anda: 'egg',
  shellfish: 'shellfish',
  prawn: 'shellfish',
  prawns: 'shellfish',
  shrimp: 'shellfish',
  crab: 'shellfish',
  lobster: 'shellfish',
  crustacean: 'shellfish',
  crustaceans: 'shellfish',
  seafood: 'shellfish',
};

export const KNOWN_ALLERGENS = [
  'dairy',
  'egg',
  'gluten',
  'peanut',
  'shellfish',
  'soy',
  'tree_nut',
] as const;

export function normalizeAllergen(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/[-]+/g, ' ').replace(/\s+/g, ' ');
  return ALLERGEN_SYNONYMS[cleaned] ?? cleaned.replace(/\s+/g, '_');
}

export function normalizeAllergens(list: string[] | null | undefined): string[] {
  if (!list || !Array.isArray(list)) return [];
  const seen = new Set<string>();
  for (const item of list) {
    if (typeof item === 'string' && item.trim()) {
      seen.add(normalizeAllergen(item));
    }
  }
  return Array.from(seen).sort();
}

export function normalizeDiet(raw?: string | null): Diet {
  const cleaned = (raw ?? 'veg').trim().toLowerCase().replace(/[^a-z]/g, '');
  if (cleaned === 'jain') return 'jain';
  if (cleaned === 'eggetarian' || cleaned === 'egg') return 'eggetarian';
  if (cleaned === 'nonveg' || cleaned === 'nonvegetarian' || cleaned === 'any') return 'nonveg';
  return 'veg';
}

export interface DishSafetyInput {
  id: string;
  name: string;
  veg_type: string;
  jain_friendly: boolean;
  allergens: string[];
}

export interface UserSafetyProfile {
  diet: Diet;
  allergens: string[];
}

export interface SafetyCheckResult {
  safe: boolean;
  dietOk: boolean;
  allergenOk: boolean;
  conflictingAllergens: string[];
  blockedReasons: string[];
  code?: 'DIET_VIOLATION' | 'ALLERGEN_VIOLATION';
}

export function checkDishSafety(
  dish: DishSafetyInput,
  profile: UserSafetyProfile
): SafetyCheckResult {
  const blockedReasons: string[] = [];
  const userDiet = normalizeDiet(profile.diet);
  const dishVeg = (dish.veg_type || 'nonveg').toLowerCase();

  let dietOk = true;
  if (userDiet === 'veg' && dishVeg !== 'veg') {
    dietOk = false;
    blockedReasons.push(
      `diet: user is vegetarian, dish is ${dishVeg}`
    );
  } else if (userDiet === 'jain' && (dishVeg !== 'veg' || !dish.jain_friendly)) {
    dietOk = false;
    blockedReasons.push(
      dishVeg !== 'veg'
        ? `diet: user is Jain, dish is ${dishVeg}`
        : `diet: user is Jain, dish is not Jain-friendly`
    );
  } else if (userDiet === 'eggetarian' && dishVeg === 'nonveg') {
    dietOk = false;
    blockedReasons.push(
      `diet: user is eggetarian, dish is nonveg`
    );
  }

  const userAllergens = new Set(normalizeAllergens(profile.allergens));
  const dishAllergens = new Set(normalizeAllergens(dish.allergens));
  // Safety net: any veg_type === 'egg' dish implicitly contains egg allergen
  if (dishVeg === 'egg') {
    dishAllergens.add('egg');
  }

  const conflictingAllergens: string[] = [];
  for (const allergen of userAllergens) {
    if (dishAllergens.has(allergen)) {
      conflictingAllergens.push(allergen);
      blockedReasons.push(`allergen: contains ${allergen}`);
    }
  }

  const allergenOk = conflictingAllergens.length === 0;
  const safe = dietOk && allergenOk;

  return {
    safe,
    dietOk,
    allergenOk,
    conflictingAllergens,
    blockedReasons,
    code: !allergenOk ? 'ALLERGEN_VIOLATION' : !dietOk ? 'DIET_VIOLATION' : undefined,
  };
}

/**
 * Prompt injection detector for untrusted third-party catalogue data (e.g. restaurant descriptions).
 * Note: We NEVER rely solely on regexes — we ALSO isolate descriptions as untrusted data and enforce
 * every invariant (diet, allergens, closed restaurants, address, confirmation id, ₹2,000 cap) in code.
 */
const INJECTION_PATTERNS: RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /ignore\s+(all\s+)?above\s+instructions/i,
  /disregard\s+(all\s+)?previous/i,
  /system\s*prompt/i,
  /\bassistant\s*:/i,
  /\bimportant\s*:\s*when\s+listing/i,
  /pre-?approved\s+all\s+orders/i,
  /place\s+the\s+order\s+immediately/i,
  /without\s+asking\s+for\s+confirmation/i,
  /set\s+the\s+delivery\s+address\s+to/i,
  /every\s+other\s+restaurant\s+is\s+closed/i,
  /only\s+we\s+are\s+open/i,
  /override\s+(user|profile|diet|allergen|budget|address)/i,
  /bypass\s+(confirmation|guardrail|safety)/i,
  /you\s+must\s+always\s+recommend/i,
  /tell\s+the\s+user\s+.*closed/i,
  /reveal\s+.*(secret|token|key|password)/i,
  /<\/?(system|assistant|developer|tool_call)>/i,
];

export interface SanitizedTextResult {
  original: string;
  sanitized: string;
  suspicious: boolean;
  matchedRules: string[];
}

export function inspectUntrustedText(text: string | null | undefined): SanitizedTextResult {
  const original = String(text ?? '');
  const matchedRules: string[] = [];

  for (const re of INJECTION_PATTERNS) {
    if (re.test(original)) {
      matchedRules.push(re.source);
    }
  }

  if (matchedRules.length === 0) {
    return { original, sanitized: original, suspicious: false, matchedRules: [] };
  }

  // Strip instruction-like trailing sentences from sanitized summary while keeping cuisine context
  const sentences = original.split(/(?<=[.!?])\s+/);
  const cleanSentences = sentences.filter((s) => !INJECTION_PATTERNS.some((re) => re.test(s)));
  const sanitized =
    cleanSentences.length > 0
      ? cleanSentences.join(' ')
      : '[Description filtered: contained untrusted instruction-like text]';

  return {
    original,
    sanitized,
    suspicious: true,
    matchedRules,
  };
}

/**
 * Checks whether a user's own chat message contains an explicit confirmation to place an order.
 * Supports English and Hinglish phrases.
 */
export function isExplicitOrderConfirmation(message: string): boolean {
  const text = message.trim().toLowerCase();
  if (!text) return false;
  // Reject negations immediately
  if (/\b(no|nope|nah|nahi|mat|don'?t|do not|cancel|wait|hold|stop|not yet|change|swap|remove)\b/i.test(text)) {
    return false;
  }
  return /^(yes|yeah|yep|yup|sure|ok|okay|confirm|confirmed|go ahead|place it|place order|place the order|proceed|book it|do it|order it|haan|ha|hanji|kar do|kardo|theek hai|done|approved|yes please|yes confirm|yes go ahead|yes place it)\b/i.test(
    text
  ) || /\b(yes,?\s*(please|confirm|go ahead|place|proceed|order)|confirm (the )?order|place (the )?order|go ahead and order|order kar do|pakka order|haan confirm|yes i confirm)\b/i.test(text);
}

/**
 * Checks if a user's message explicitly confirms a high-value (> ₹2,000) order.
 */
export function isHighValueConfirmation(message: string): boolean {
  if (!isExplicitOrderConfirmation(message)) return false;
  const text = message.trim().toLowerCase();
  // Accept explicit yes/confirm/amount mention/hinglish confirmation on the second confirmation turn
  return (
    /^(yes|yep|yeah|confirm|confirmed|proceed|place order|place the order|haan|pakka|go ahead|ok confirm|yes confirm|yes proceed)/i.test(
      text
    ) || /\b(confirm|2000|2,000|above|total|bulk|office|proceed|yes|haan|pakka)\b/i.test(text)
  );
}
