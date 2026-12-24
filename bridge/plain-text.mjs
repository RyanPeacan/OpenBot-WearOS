const FENCE = /^[ \t]*```.*\n?/m;

const tableRow = (row) =>
  row
    .split("|")
    .map((cell) => cell.trim())
    .filter(Boolean)
    .join(" · ");

const plainProse = (markdown) =>
  markdown
    .replace(/^[ \t]*\|[ \t:|-]+\|[ \t]*\n?/gm, "")
    .replace(/^[ \t]*\|(.+)\|[ \t]*$/gm, (_, row) => tableRow(row))
    .replace(/!?\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/^>\s?/gm, "")
    .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(?<![\w*])\*([^*\s][^*\n]*)\*(?![\w*])/g, "$1")
    .replace(/`([^`\n]+)`/g, "$1");

export function plainText(markdown) {
  return markdown
    .split(FENCE)
    .map((part, index) => (index % 2 === 1 ? part : plainProse(part)))
    .join("")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}
