// Characters that control a terminal, or change how the text around them is shown.
const HIDDEN = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g;

/** Documents and file names can contain such characters. @param {string} text @param {string} [replacement] */
export function printable(text, replacement = '?') {
  return text.replace(HIDDEN, replacement);
}
