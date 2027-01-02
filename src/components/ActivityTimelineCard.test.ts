import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Milk } from "lucide-react";

import ActivityTimelineCard, { isLongQuantity } from "./ActivityTimelineCard";

test("activity card keeps short quantities in the title row", () => {
  assert.equal(isLongQuantity("150 ml"), false);
  const html = renderToStaticMarkup(createElement(ActivityTimelineCard, {
    icon: Milk, title: "Bottlefeed", when: "10:30 hrs", quantity: "150 ml", onEdit: () => {},
  }));
  assert.match(html, /max-w-\[50%\][^>]*>150 ml<\/span>/);
  assert.doesNotMatch(html, /pl-6[^>]*>150 ml/);
});

test("activity card puts long quantities on an indented line below the title", () => {
  const quantity = "Atrovent 1ml + Pulmicort 1 ampoule / Atrovent 1ml + saline 2ml";
  assert.equal(isLongQuantity(quantity), true);
  const html = renderToStaticMarkup(createElement(ActivityTimelineCard, {
    icon: Milk, title: "Nebuliser", when: "10:30 hrs", quantity, onEdit: () => {},
  }));
  assert.match(html, /mt-0\.5 block pl-6 break-words text-sm text-warm-brown/);
  assert.ok(html.includes(`>${quantity}</span>`));
  assert.doesNotMatch(html, /max-w-\[50%\][^>]*Atrovent/);
});

test("activity card consolidates into a compact two-line summary", () => {
  const html = renderToStaticMarkup(
    createElement(ActivityTimelineCard, {
      icon: Milk,
      title: "Bottlefeed",
      when: "10:30 hrs",
      elapsed: "1h 5m ago",
      subcategory: "Formula",
      quantity: "120 ml",
      comment: "A complete feed comment must stay visible.",
      createdBy: "Preview tester",
      onEdit: () => {},
    }),
  );

  assert.match(html, /data-activity-card/);
  // Row uses 14px title + 12px metadata tokens, not brittle full class chains.
  assert.match(html, /text-sm/);
  assert.match(html, /text-xs/);
  assert.match(html, />Bottlefeed</);
  assert.match(html, />120 ml</);
  assert.match(html, /10:30 hrs · 1h 5m ago/);
  assert.match(html, />Formula</);
  assert.match(html, /A complete feed comment must stay visible\./);
  assert.match(html, /Entered by Preview tester/);
  // The whole row opens the editor; delete lives inside the editor.
  assert.equal((html.match(/<button/g) ?? []).length, 1);
  assert.match(html, /aria-label="Edit bottlefeed activity"/);
  assert.doesNotMatch(html, /Delete/);
});

test("activity card keeps full note text and comments without clamping", () => {
  const note =
    "Full note text, never replaced by a generic Note title.\nThis second line should remain visible in the activity diary.";
  const html = renderToStaticMarkup(
    createElement(ActivityTimelineCard, {
      icon: Milk,
      title: note,
      when: "10:30 hrs",
      elapsed: "2m ago",
      multiline: true,
      comment: "Trailing comment stays visible.",
      onEdit: () => {},
    }),
  );

  assert.ok(html.includes("Full note text, never replaced by a generic Note title."));
  assert.ok(html.includes("This second line should remain visible in the activity diary."));
  assert.match(html, /whitespace-pre-wrap/);
  assert.doesNotMatch(html, /line-clamp/);
  // Multiline notes must not be truncated to a single line.
  assert.doesNotMatch(html, /truncate/);
  assert.match(html, /Trailing comment stays visible\./);
});

test("read-only care markers keep the layout but drop every action control", () => {
  const html = renderToStaticMarkup(
    createElement(ActivityTimelineCard, {
      icon: Milk,
      title: "Care started",
      when: "09:00 hrs",
      elapsed: "3h ago",
      createdBy: "childcare",
      readOnly: true,
      onEdit: () => {},
    }),
  );

  assert.match(html, /data-activity-card/);
  assert.match(html, />Care started</);
  assert.match(html, /Entered by childcare/);
  // Read-only markers are static markup: no edit affordance, no delete action.
  assert.equal((html.match(/<button/g) ?? []).length, 0);
  assert.doesNotMatch(html, /aria-label="Delete/);
});
