/**
 * Custom section templates: `--template <file>` replaces the default
 * Keep a Changelog block with a text file containing `{{placeholders}}`.
 */

import { allEntries, sectionBody, sectionHeading, type RenderOptions } from "./changelog.ts";
import { countEntries } from "./changelog.ts";

export const PLACEHOLDERS = [
  "version",
  "date",
  "compareUrl",
  "heading",
  "sections",
  "entries",
  "count",
  "repository",
] as const;

export type Placeholder = (typeof PLACEHOLDERS)[number];

const PATTERN = /\{\{\s*([^}]*?)\s*\}\}/g;

/** Problems with a template, as human-readable lines. Empty means it is fine. */
export function templateErrors(template: string): string[] {
  const errors: string[] = [];
  for (const match of template.matchAll(PATTERN)) {
    const name = match[1] ?? "";
    if (!(PLACEHOLDERS as readonly string[]).includes(name)) {
      errors.push(`unknown placeholder "{{${name}}}" (known: ${PLACEHOLDERS.join(", ")})`);
    }
  }
  return errors;
}

/** Fills a validated template for one changelog section. */
export function renderTemplate(template: string, options: RenderOptions): string {
  const values: Record<Placeholder, string> = {
    version: options.version ?? "Unreleased",
    date: options.version !== null && options.date !== null ? options.date : "",
    compareUrl: options.compareUrl ?? "",
    heading: sectionHeading(options),
    sections: sectionBody(options.sections, options.repository),
    entries: allEntries(options.sections, options.repository),
    count: String(countEntries(options.sections)),
    repository: options.repository ?? "",
  };
  return template.replace(PATTERN, (whole, name: string) =>
    (PLACEHOLDERS as readonly string[]).includes(name) ? values[name as Placeholder] : whole,
  );
}
