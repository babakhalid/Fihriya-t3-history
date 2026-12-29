import { assert, it } from "@effect/vitest";
import * as Schema from "effect/Schema";

import { LAYOUT_FIELDS, PaperLayout } from "@fihriya/shared/paperLayout";

import { headingPages, printTemplate, withPageNumbers } from "./exportLayout.ts";

it("reads the page of every heading from a print, and writes it into the contents", () => {
  const print = [
    "2 0 obj\n<</Type /Page\n/Parent 14 0 R>>\nendobj",
    "9 0 obj\n<</Type /Page\n/Parent 13 0 R>>\nendobj",
    "13 0 obj\n<</Type /Pages\n/Parent 14 0 R\n/Kids [9 0 R 12 0 R]>>\nendobj",
    "14 0 obj\n<</Type /Pages\n/Count 3\n/Kids [2 0 R 13 0 R]>>\nendobj",
    "15 0 obj\n<</fihriya-1 [2 0 R /XYZ 0 1 0]\n/fihriya-2 [12 0 R /XYZ 0 1 0]>>\nendobj",
  ].join("\n");
  const pages = headingPages(new TextEncoder().encode(print));
  assert.deepStrictEqual(
    [...pages],
    [
      ["fihriya-1", 1],
      ["fihriya-2", 3],
    ],
  );
  assert.strictEqual(
    withPageNumbers('<span class="page" data-mark="fihriya-2"></span>', pages),
    '<span class="page" data-mark="fihriya-2">3</span>',
  );
});

it("a layout cannot reach out of its style sheet or into pandoc's template", () => {
  const page = printTemplate({ header: '"} </style><script> $body$' }, "");
  assert.notInclude(page, "<script>");
  assert.strictEqual(page.split("</style>").length, 2);
  assert.strictEqual(page.split("\n$body$\n").length, 2);
  const decode = Schema.decodeUnknownSync(PaperLayout);
  assert.throws(() => decode({ accent: "red; }" }));
  assert.throws(() => decode({ font: 'A"; }' }));
});

it("tells the agents every setting there is", () => {
  for (const name of Object.keys(PaperLayout.fields)) assert.include(LAYOUT_FIELDS, `\`${name}\``);
});
