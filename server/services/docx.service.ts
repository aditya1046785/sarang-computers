import fs from 'node:fs';
import path from 'node:path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import type { FieldFormat, OpenFieldDef } from '../types.js';
import { LAYOUTS_DIR } from '../config.js';

/**
 * Strip ASCII control chars (except normal space/tab) and trim.
 */
export function sanitizeValue(raw: unknown, maxLen?: number): string {
  const str = String(raw ?? '')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .trim();
  if (maxLen && maxLen > 0 && str.length > maxLen) {
    return str.slice(0, maxLen);
  }
  return str;
}

export function applyFieldFormat(value: string, format: FieldFormat): string {
  if (!value) return '';
  switch (format) {
    case 'upper':
      return value.toUpperCase();
    case 'lower':
      return value.toLowerCase();
    case 'title':
      return value
        .toLowerCase()
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
    default:
      return value;
  }
}

export function formatAndValidateOpenFields(
  openFields: OpenFieldDef[],
  inputValues: Record<string, unknown>,
  strictRequired = true
): { values: Record<string, string>; primaryIdentifier: string | null; errors: string[] } {
  const values: Record<string, string> = {};
  const errors: string[] = [];

  for (const field of openFields) {
    const cleaned = sanitizeValue(inputValues[field.key], field.maxLen || 120);
    if (strictRequired && field.required && !cleaned) {
      errors.push(`${field.label || field.key} is required`);
    }
    values[field.key] = applyFieldFormat(cleaned, field.format || 'none');
  }

  // Pick roll number field if present, otherwise first non-empty open field
  const rollField = openFields.find((f) => /roll|reg|id|enroll|prn/i.test(f.key) || /roll|reg|enroll|prn/i.test(f.label));
  const primaryIdentifier =
    (rollField ? values[rollField.key] : null) ||
    (openFields[0] ? values[openFields[0].key] : null) ||
    null;

  return {
    values,
    primaryIdentifier: primaryIdentifier ? primaryIdentifier.toUpperCase() : null,
    errors,
  };
}

/**
 * Resolves a stored layout relative filename safely inside LAYOUTS_DIR.
 */
export function resolveLayoutPath(relativeFileName: string): string {
  const safeBase = path.basename(relativeFileName);
  const fullPath = path.resolve(LAYOUTS_DIR, safeBase);
  if (!fullPath.startsWith(path.resolve(LAYOUTS_DIR))) {
    throw new Error('Invalid layout file path');
  }
  return fullPath;
}

/**
 * Auto-extracts `{tag}` placeholders from a .docx file across document body, headers, and footers.
 * Strips inner XML tags before matching so Word split-runs (e.g. `<w:t>{na</w:t><w:t>me}</w:t>`)
 * are still detected reliably without extra runtime dependencies like lodash.
 */
export function extractTagsFromDocx(filePath: string): string[] {
  const content = fs.readFileSync(filePath);
  const zip = new PizZip(content);

  // Validate that docxtemplater can parse the template cleanly
  new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',
  });

  const targetXmlFiles = Object.keys(zip.files).filter((name) =>
    /^word\/(document|header\d+|footer\d+)\.xml$/i.test(name)
  );

  const found = new Set<string>();
  const tagRegex = /\{([^{}\r\n]{1,64})\}/g;

  for (const xmlName of targetXmlFiles) {
    const file = zip.file(xmlName);
    if (!file) continue;
    const rawXml = file.asText();
    // Join text inside each paragraph so split Word runs collapse cleanly
    const paragraphs = rawXml.split(/<\/w:p>/i);
    for (const para of paragraphs) {
      const text = para.replace(/<[^>]+>/g, '');
      let match: RegExpExecArray | null;
      while ((match = tagRegex.exec(text)) !== null) {
        const key = match[1].trim();
        // Skip docxtemplater loop/conditional markers (#, /, ^) and spaces-only
        if (key && /^[A-Za-z_][A-Za-z0-9_.\-]*$/.test(key)) {
          found.add(key);
        }
      }
    }
  }

  return Array.from(found);
}

/**
 * Renders a .docx template with resolved values and returns the resulting Buffer.
 */
export function renderDocxBuffer(
  layoutRelativePath: string,
  resolvedValues: Record<string, string>
): Buffer {
  const fullPath = resolveLayoutPath(layoutRelativePath);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Master layout file missing: ${layoutRelativePath}`);
  }

  const content = fs.readFileSync(fullPath);
  const zip = new PizZip(content);

  const doc = new Docxtemplater(zip, {
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',
  });

  doc.render(resolvedValues);
  return doc.getZip().generate({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  });
}

/**
 * Converts a raw tag key like "student_name" or "rollNo" into a friendly label.
 */
export function humanizeTag(key: string): string {
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}
