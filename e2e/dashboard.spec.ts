import { mkdir } from "node:fs/promises";
import { createClient } from "@libsql/client";
import { expect, test } from "@playwright/test";
import { fixtureNames, seedFixture, setFixtureCookies } from "./fixtures";

for (const name of fixtureNames) {
  test(name, async ({ page, context }) => {
    const url = process.env.TURSO_DATABASE_URL;
    if (!url?.startsWith("file:")) throw new Error("Run bash scripts/verify.sh ui to create an isolated file database.");
    const client = createClient({ url, authToken: "" });
    try {
      const fixture = await seedFixture(name, client);
      await setFixtureCookies(context, fixture);
      await page.goto("/dashboard");
      await expect(page.getByRole("button", { name: "Baby settings for Robin" })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Today’s milk consumption" })).toBeVisible();

      if (name === "fresh-day") {
        await expect(page.getByLabel("Recent bottle feeds")).toContainText("150 ml");
        await page.getByRole("button", { name: "Add activity", exact: true }).click();
        await page.getByRole("button", { name: /^Bottlefeed/ }).click();
        const form = page.getByRole("dialog", { name: "Log Bottlefeed" });
        await form.getByRole("button", { name: "Formula", exact: true }).click();
        await form.getByLabel("Amount (ml)", { exact: true }).fill("123");
        const saved = page.waitForResponse(response => response.url().endsWith("/api/activities") && response.request().method() === "POST");
        await form.getByRole("button", { name: "Log activity", exact: true }).click();
        expect((await saved).ok()).toBeTruthy();
        await expect(form).toBeHidden();
        await expect(page.getByLabel("Recent bottle feeds").getByLabel("123 ml consumed").filter({ visible: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Edit bottlefeed activity", exact: true }).filter({ hasText: "123 ml" })).toBeVisible();
        // Also prove persistence across a fresh dashboard load.
        await page.reload();
        await expect(page.getByLabel("Recent bottle feeds").getByLabel("123 ml consumed").filter({ visible: true })).toBeVisible();
        // Imported poo (stored as "yes") reads as poop in the diary and survives an edit.
        const pooRow = page.getByRole("button", { name: "Edit diaper activity", exact: true }).filter({ hasText: "Poop" }).filter({ hasNotText: /poop [ML]/ }).first();
        await expect(pooRow).toBeVisible();
        await pooRow.scrollIntoViewIfNeeded();
        await page.screenshot({ path: ".verify/shots/imported-poo.png" });
        await pooRow.click();
        const edit = page.getByRole("dialog", { name: /^Edit diaper$/i });
        await expect(edit.getByRole("button", { name: "Yes", exact: true })).toBeVisible();
        await page.screenshot({ path: ".verify/shots/imported-poo-edit.png" });
        await edit.getByRole("button", { name: "Close activity form" }).click();
        await page.getByRole("button", { name: "Add activity", exact: true }).click();
        await page.getByRole("button", { name: /^Solids/ }).click();
        const solidsForm = page.getByRole("dialog", { name: "Log solids" });
        await solidsForm.getByLabel("Add a food").fill("Banana");
        await solidsForm.getByRole("button", { name: "Add", exact: true }).click();
        await solidsForm.getByLabel("Add a food").fill("Egg");
        await solidsForm.getByRole("button", { name: "Add", exact: true }).click();
        await page.screenshot({ path: ".verify/shots/solids-log-form.png" });
        // Optional details sit behind "More details".
        await solidsForm.getByText("More details").click();
        await solidsForm.getByRole("button", { name: "Finger food" }).click();
        await expect(solidsForm.getByText(/Soft strips|Pea-sized|bite-sized/)).toBeVisible();
        await solidsForm.getByRole("button", { name: "Save solids" }).click();
        await expect(solidsForm).toBeHidden();
        await page.getByRole("tab", { name: "Solids" }).click();
        await expect(page.getByRole("button", { name: "Open food list, 2 foods tried" })).toBeVisible();
        await expect(page.locator(".milk-consumption-card")).toContainText(/Breakfast|Lunch|Tea|Dinner/);
        await page.locator(".milk-consumption-card").screenshot({ path: ".verify/shots/solids-tab.png" });
        await page.getByRole("button", { name: /^Open food list/ }).click();
        await expect(page.getByRole("dialog", { name: "Foods" })).toContainText("2 of 100");
        await page.screenshot({ path: ".verify/shots/solids-foods.png" });
      } else if (name === "sick-episode") {
        const health = page.getByRole("region", { name: "Health check-in" });
        await expect(health).toBeVisible();
        await expect(health).toContainText("37.8 °C");
        // Five medicines start collapsed to one row naming the next scheduled dose,
        // so the milk card stays in view; opening it lists them all.
        const medicines = health.locator("details.health-medications-disclosure");
        await expect(medicines).toContainText("5 medicines");
        await expect(medicines).toContainText("Amoxicillin");
        await expect(medicines).toContainText(/due \d{2}:\d{2} hrs · in/);
        await expect(health.getByRole("button", { name: "Log Paracetamol", exact: true })).toBeHidden();
        await expect(health.getByRole("button", { name: "Log medication", exact: true })).toBeVisible();
        const milkTop = await page.locator(".milk-consumption-card").evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
        await page.screenshot({ path: ".verify/shots/sick-meds-collapsed.png", clip: { x: 0, y: 0, width: 390, height: Math.min(milkTop + 330, 1400) } });
        await medicines.locator("summary").click();
        await expect(health.getByRole("button", { name: "Log Paracetamol", exact: true })).toBeVisible();
        // A medicine with a course length shows which day it is on and the doses done.
        await expect(health.locator("[data-medication-row]").filter({ hasText: "Amoxicillin" }).locator(".medication-course")).toHaveText(/^Day [12] of 7 · 1\/21$/);
        await page.screenshot({ path: ".verify/shots/sick-meds-expanded.png", clip: { x: 0, y: 0, width: 390, height: 1100 } });
        await expect(health.getByRole("button", { name: "Dose history for Paracetamol" })).toContainText(/\d/);
        // Logging a dose starts from the prescription's own dose, ready to save.
        await health.getByRole("button", { name: "Log Paracetamol", exact: true }).click();
        const dose = page.getByRole("dialog", { name: "Log medication" });
        await expect(dose.getByLabel("Amount given")).toHaveValue("2.5 ml");
        await expect(dose.getByText("Pre-filled from the prescription")).toBeVisible();
        await expect(dose.getByRole("button", { name: "Save dose" })).toBeEnabled();
        await page.screenshot({ path: ".verify/shots/medication-prefill.png" });
        await dose.getByRole("button", { name: "Close medication log" }).click();
        await expect(dose).toBeHidden();
        // Removing a medication takes it off the card after a confirm (doses stay in the diary).
        await health.getByRole("button", { name: "Dose history for Ibuprofen" }).click();
        const ibuprofenHistory = health.locator("[id^='medication-history-']:not([hidden])");
        await ibuprofenHistory.getByRole("button", { name: "Edit", exact: true }).first().click();
        const removeButton = health.getByRole("button", { name: "Remove medication" });
        await expect(removeButton).toBeVisible();
        await removeButton.scrollIntoViewIfNeeded();
        await page.screenshot({ path: ".verify/shots/medication-remove.png" });
        page.once("dialog", (dialog) => dialog.accept());
        await removeButton.click();
        await expect(health.getByRole("button", { name: "Log Ibuprofen", exact: true })).toHaveCount(0);
        await expect(health.locator("details.health-medications-disclosure")).toContainText("4 medicines");
        // Set times: each time carries its own dose (nebuliser that alternates Pulmicort and saline).
        await health.getByRole("button", { name: "Add medication prescription" }).click();
        const rx = page.locator("dialog[aria-labelledby='medication-prescription-title']");
        await rx.getByLabel("Medication name").fill("Nebuliser");
        await rx.getByLabel("As needed").uncheck();
        await rx.getByLabel("At set times, each with its own dose").check();
        await expect(rx.getByLabel("Prescribed dose")).toHaveCount(0);
        await rx.getByLabel("Time 1", { exact: true }).fill("08:00");
        await rx.getByLabel("Dose at time 1").fill("Atrovent 1 ml + Pulmicort 1 ampoule");
        await rx.getByRole("button", { name: "Add time" }).click();
        await expect(rx.getByLabel("Time 2", { exact: true })).toHaveValue("12:00");
        await rx.getByLabel("Dose at time 2").fill("Atrovent 1 ml + saline 2 ml");
        await rx.getByLabel("Course length (days, optional)").fill("5");
        await page.screenshot({ path: ".verify/shots/medication-set-times.png" });
        await rx.getByRole("button", { name: "Save medication" }).click();
        await expect(rx).toBeHidden();
        await expect(health).toContainText(/2× daily · next (08|12):00/);
        // 5 days × 2 times, none given yet.
        await expect(health).toContainText("0/10 · 2× daily");
      } else if (name === "childcare-checked-in") {
        const status = page.getByRole("button", { name: "Childcare status: in childcare" });
        await expect(status).toBeVisible();
        await status.click();
        await expect(page.getByRole("heading", { name: "Robin is in childcare" })).toBeVisible();
        await expect(page.getByRole("region", { name: "Childcare", exact: true })).toContainText("Checked in");
        // Previous sessions start collapsed, with a count and the pending-import hint.
        const care = page.getByRole("region", { name: "Childcare", exact: true });
        const previous = care.locator("summary", { hasText: "Previous sessions (2) · 1 to import" });
        await expect(previous).toBeVisible();
        await expect(care.getByRole("button", { name: "Edit session" }).first()).toBeHidden();
        await previous.click();
        await expect(care.getByRole("button", { name: "Edit session" }).first()).toBeVisible();
        await previous.scrollIntoViewIfNeeded();
        await page.screenshot({ path: ".verify/shots/childcare-sessions-open.png" });
        await previous.click();
        await expect(care.getByRole("button", { name: "Edit session" }).first()).toBeHidden();
        await page.getByRole("button", { name: "Close baby settings" }).click();
      } else if (name === "milk-bank") {
        const bank = page.getByRole("region", { name: "Breastmilk bank" });
        await expect(bank).toBeVisible();
        await expect(bank).toContainText("1040");
        await bank.getByRole("button", { name: "Show frozen milk details" }).click();
        await expect(bank.getByRole("button", { name: "Thaw 180 ml packet" })).toBeVisible();
      } else if (name === "asleep-blips") {
        const card = page.getByRole("region", { name: "Sleep status" });
        // The Blip button is hidden (SLEEP_BLIP_CONTROL_VISIBLE = false); history stays.
        await expect(card).toBeVisible();
        await expect(card.getByRole("button", { name: "Start a blip (crying in his sleep)" })).toHaveCount(0);
        await expect(card).not.toContainText("this sleep");
        // Night plan target under the timer while asleep at night (the fixture's sleep is a night sleep 18:00-06:59 SGT).
        const sgtHour = new Date(Date.now() + 8 * 3_600_000).getUTCHours();
        const target = card.getByText(/bottle · \d+ ml|settle first/);
        if (sgtHour >= 18 || sgtHour < 4) await expect(target).toContainText("01:00 bottle · 120 ml");
        else if (sgtHour >= 7) await expect(target).toHaveCount(0);
        await mkdir(".verify/shots", { recursive: true });
        await page.screenshot({ path: ".verify/shots/asleep-blips-hidden.png", fullPage: true });
        await page.getByRole("button", { name: "View wake window and nap charts" }).click();
        const nights = page.getByRole("region", { name: "Night feeds" });
        await expect(nights.getByRole("heading", { name: "Night plan", exact: true })).toBeVisible();
        await expect(nights).toContainText("1 feed · 120 ml");
        await nights.scrollIntoViewIfNeeded();
        await page.screenshot({ path: ".verify/shots/asleep-blips-chart.png" });
        await nights.getByRole("heading", { name: "Night plan", exact: true }).evaluate(element => element.scrollIntoView({ block: "center" }));
        await page.screenshot({ path: ".verify/shots/asleep-blips-plan.png" });
        await page.getByRole("button", { name: "Close", exact: true }).click();
      } else {
        await expect(page.getByRole("button", { name: "Stop & log", exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Left side", exact: true })).toBeVisible();
        await expect(page.getByRole("button", { name: "Right side", exact: true })).toBeVisible();
      }
      await mkdir(".verify/shots", { recursive: true });
      await page.screenshot({ path: `.verify/shots/${name}.png`, fullPage: true });
    } finally {
      client.close();
    }
  });
}
