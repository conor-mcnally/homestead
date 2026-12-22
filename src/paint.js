// Terminal colour helpers. Colour turns off with NO_COLOR, or when output isn't a terminal.
const useColor = () => !process.env.NO_COLOR && (process.stdout.isTTY || Boolean(process.env.FORCE_COLOR));

export const paint = (text, [r, g, b]) => (useColor() ? `\x1b[38;2;${r};${g};${b}m${text}\x1b[39m` : text);
export const bold = (text) => (useColor() ? `\x1b[1m${text}\x1b[22m` : text);
export const dim = (text) => (useColor() ? `\x1b[2m${text}\x1b[22m` : text);
export const width = (text) => [...text.replace(/\x1b\[[0-9;]*m/g, '')].length;

export const clip = (text, size) => ([...text].length > size ? `${[...text].slice(0, size - 1).join('')}…` : text);
export const padEnd = (text, size) => text + ' '.repeat(Math.max(0, size - width(text)));
export const center = (text, size) => padEnd(' '.repeat(Math.max(0, Math.floor((size - width(text)) / 2))) + text, size);
