// Source: My First Skool menu photos in ~/mcphee-menu (sent 2026-12-11).
// Update this file when the centre's menu changes.
import type { SolidsMeal } from "./solids";

type AgeColumn = "7-9" | "10-12" | "13-18";
type MenuWeek = "week13" | "week24";

const MENU: Record<MenuWeek, Record<string, Record<SolidsMeal, [string, string, string]>>> = {
  week13: {
    Mon: { breakfast: ["oatmeal with fruits", "oatmeal with fruits", "oatmeal with fruits"], lunch: ["steamed bean curd with fish & wolfberries", "steamed bean curd with fish & wolfberries", "steamed bean curd with fish & wolfberries"], tea: ["potato puree", "potato puree", "potato puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Tue: { breakfast: ["banana puree", "banana puree", "banana pancake"], lunch: ["brown rice porridge with sweet potato & chicken", "brown rice porridge with sweet potato & chicken", "brown rice porridge with sweet potato & chicken"], tea: ["spinach & carrot puree", "spinach & carrot puree", "spinach & carrot puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Wed: { breakfast: ["oatmeal with fruits", "oatmeal with fruits", "oatmeal with fruits"], lunch: ["cream of potato, fish & carrot soup", "cream of potato, fish & carrot soup with toast", "cream of potato, fish & carrot soup with toast"], tea: ["sweet potato puree", "sweet potato puree", "sweet potato puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Thu: { breakfast: ["apple puree", "apple puree", "apple puree sandwich"], lunch: ["brown rice porridge with spinach & minced chicken", "brown rice porridge with spinach & minced chicken", "brown rice porridge with spinach & minced chicken"], tea: ["carrot & potato puree", "carrot & potato puree", "carrot & potato puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Fri: { breakfast: ["oatmeal with fruits", "oatmeal with fruits", "oatmeal with fruits"], lunch: ["brown rice porridge with chicken, potato & wolfberries", "brown rice porridge with chicken, potato & wolfberries", "brown rice porridge with chicken, potato & wolfberries"], tea: ["pumpkin & carrot puree", "pumpkin & carrot puree", "pumpkin & carrot puree"], dinner: ["", "", ""], snack: ["", "", ""] },
  },
  week24: {
    Mon: { breakfast: ["apple puree", "apple puree", "apple puree sandwich"], lunch: ["brown rice porridge with carrot & fish", "brown rice porridge with carrot & fish", "brown rice porridge with carrot & fish"], tea: ["cauliflower & potato puree", "cauliflower & potato puree", "cauliflower & potato puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Tue: { breakfast: ["spinach puree", "spinach puree", "spinach puree"], lunch: ["pureed potato, spinach & chicken", "mashed potato, spinach & chicken", "baked potato, spinach & chicken"], tea: ["apple & pear puree", "apple & pear puree", "apple & pear puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Wed: { breakfast: ["oatmeal with fruits", "oatmeal with fruits", "oatmeal with fruits"], lunch: ["brown rice porridge with fish, potatoes & wolfberries", "brown rice porridge with fish, potatoes & wolfberries", "brown rice porridge with fish, potatoes & wolfberries"], tea: ["pumpkin puree", "pumpkin puree", "pumpkin puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Thu: { breakfast: ["banana puree", "banana puree", "banana pancake"], lunch: ["steamed bean curd with minced chicken & wolfberries", "steamed bean curd with minced chicken & wolfberries", "steamed bean curd with minced chicken & wolfberries"], tea: ["sweet potato puree", "sweet potato puree", "sweet potato puree"], dinner: ["", "", ""], snack: ["", "", ""] },
    Fri: { breakfast: ["honeydew puree", "honeydew puree", "honeydew puree sandwich"], lunch: ["carrot, fish & spinach soup", "carrot, fish & spinach soup with toast", "carrot, fish & spinach soup with toast"], tea: ["carrot puree", "carrot puree", "carrot puree"], dinner: ["", "", ""], snack: ["", "", ""] },
  },
};

const sgtParts = (timestamp: number) => {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Singapore", year: "numeric", month: "2-digit", day: "2-digit", weekday: "short" }).formatToParts(new Date(timestamp));
  return Object.fromEntries(parts.map((part) => [part.type, part.value])) as Record<string, string>;
};

function ageMonths(birthDate: number, date: { year: number; month: number; day: number }): number {
  const birth = sgtParts(birthDate);
  let months = (date.year - Number(birth.year)) * 12 + date.month - Number(birth.month);
  if (date.day < Number(birth.day)) months--;
  return months;
}

export function childcareMenuDish(startedAt: number, meal: SolidsMeal, birthDate: number | null): string | null {
  if (birthDate == null || !["breakfast", "lunch", "tea"].includes(meal)) return null;
  const parts = sgtParts(startedAt);
  if (parts.weekday === "Sat" || parts.weekday === "Sun") return null;
  const date = { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
  const age = ageMonths(birthDate, date);
  if (age >= 19) return null;
  const column: AgeColumn = age < 10 ? "7-9" : age < 13 ? "10-12" : "13-18";
  const columnIndex = column === "7-9" ? 0 : column === "10-12" ? 1 : 2;
  const dateUtc = Date.UTC(date.year, date.month - 1, date.day);
  const mondayUtc = dateUtc - ((new Date(dateUtc).getUTCDay() + 6) % 7) * 86400000;
  const anchor = Date.UTC(2026, 11, 14);
  const weekOffset = Math.round((mondayUtc - anchor) / (7 * 86400000));
  const week: MenuWeek = ((weekOffset % 2) + 2) % 2 === 0 ? "week13" : "week24";
  const day = parts.weekday === "Mon" ? "Mon" : parts.weekday === "Tue" ? "Tue" : parts.weekday === "Wed" ? "Wed" : parts.weekday === "Thu" ? "Thu" : "Fri";
  return MENU[week][day][meal][columnIndex] || null;
}
