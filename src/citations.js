const CITATION = /\[(\d+(?:\s*,\s*\d+)*)\]/g;
const HREF_PREFIX = "#passage-";

// Turn "[1]" or "[1, 2]" into link nodes, but only for passages that exist
function splitCitations(text, passageCount) {
  const nodes = [];
  let last = 0;

  for (const match of text.matchAll(CITATION)) {
    const numbers = match[1].split(",").map(Number);

    if (numbers.some((n) => n < 1 || n > passageCount)) continue;

    if (match.index > last) {
      nodes.push({ type: "text", value: text.slice(last, match.index) });
    }

    numbers.forEach((n) =>
      nodes.push({
        type: "link",
        url: `${HREF_PREFIX}${n}`,
        children: [{ type: "text", value: String(n) }],
      })
    );

    last = match.index + match[0].length;
  }

  if (last < text.length) {
    nodes.push({ type: "text", value: text.slice(last) });
  }

  return nodes;
}

// Remark plugin. Code is left alone because it is not stored in text nodes.
export function remarkCitations({ passageCount = 0 } = {}) {
  const visit = (node) => {
    if (!node.children || node.type === "link") return;

    node.children = node.children.flatMap((child) => {
      if (child.type === "text") {
        return splitCitations(child.value, passageCount);
      }

      visit(child);
      return [child];
    });
  };

  return (tree) => {
    if (passageCount > 0) visit(tree);
  };
}

export function citationNumber(href) {
  return href?.startsWith(HREF_PREFIX)
    ? Number(href.slice(HREF_PREFIX.length))
    : null;
}

const words = (text) =>
  new Set(text.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []);

const SENTENCE = /[^.!?\n]+(?:[.!?](?!\s|$)[^.!?\n]*)*[.!?]*/g;

// Split a passage into parts, marking sentences whose words mostly appear in
// the answer. This is a text match, so it is a reading aid and not proof.
export function markMatchingSentences(passage, answer) {
  const answerWords = words(answer);
  const parts = [];
  let last = 0;

  for (const match of passage.matchAll(SENTENCE)) {
    const sentenceWords = [...words(match[0])];
    const shared = sentenceWords.filter((w) => answerWords.has(w)).length;

    if (shared < 3 || shared / sentenceWords.length < 0.6) continue;

    parts.push({ text: passage.slice(last, match.index), marked: false });
    parts.push({ text: match[0], marked: true });
    last = match.index + match[0].length;
  }

  parts.push({ text: passage.slice(last), marked: false });

  return parts;
}
