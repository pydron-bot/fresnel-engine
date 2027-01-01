import { writeFileSync } from 'node:fs';
export const size = (s) => Buffer.byteLength(s);
export function table(title, headers, rows) {
  const line = (values) =>
    '| ' + values.map((x) => String(x).replaceAll('|', '&#124;').replace(/\s+/g, ' ').trim()).join(' | ') + ' |';
  return [
    '## ' + title + ' (' + rows.length + ')',
    '',
    line(headers),
    line(headers.map(() => '---')),
    ...rows.map(line),
    '',
  ].join('\n');
}
export function save(file, ...parts) {
  const body = parts.join('\n').trim() + '\n';
  writeFileSync(new URL(file + '.md', import.meta.url), body);
  console.log(file, size(body));
}
