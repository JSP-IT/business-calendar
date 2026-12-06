/** Offers bytes or text to the user as a downloaded file. */
export function download(content, fileName, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Reads a file as UTF-8 text. */
export async function readText(file) {
  return new TextDecoder('utf-8').decode(await file.arrayBuffer());
}

/** A safe file name: letters, digits and dashes. */
export function fileName(name, extension) {
  const base = name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 60);
  return `${base || 'calendar'}.${extension}`;
}
