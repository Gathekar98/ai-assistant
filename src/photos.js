import { createContext } from "react";

// Must match the marker described in backend/image-search.js
const MARKER = /\[\[photo:\s*([^\]\n]{1,100}?)\s*\]\]/gi;

// The end of an answer that is still being written, such as "[[photo: Red"
const UNFINISHED_MARKER = /\[\[?(?:p[^\]]*\]?)?$/i;

const MAX_MARKERS = 6;

export const PhotoContext = createContext({});

export function removePhotoMarkers(text) {
  return text.replace(MARKER, "").replace(/\n{3,}/g, "\n\n").trim();
}

// Split one paragraph into text and photo blocks
function splitParagraph(paragraph, takeSubject) {
  const blocks = [];
  let inline = [];

  const endParagraph = () => {
    const hasContent = inline.some(
      (node) => node.type !== "text" || node.value.trim()
    );

    if (hasContent) blocks.push({ type: "paragraph", children: inline });
    inline = [];
  };

  for (const node of paragraph.children) {
    if (node.type !== "text") {
      inline.push(node);
      continue;
    }

    let last = 0;

    for (const match of node.value.matchAll(MARKER)) {
      inline.push({ type: "text", value: node.value.slice(last, match.index) });
      endParagraph();
      last = match.index + match[0].length;

      if (takeSubject(match[1])) {
        blocks.push({
          type: "answerPhotos",
          data: {
            hName: "answer-photos",
            hProperties: { subject: match[1] },
          },
          children: [],
        });
      }
    }

    inline.push({
      type: "text",
      value: node.value.slice(last).replace(UNFINISHED_MARKER, ""),
    });
  }

  endParagraph();
  return blocks;
}

// Remark plugin that turns photo markers into <answer-photos> elements
export function remarkPhotos() {
  return (tree) => {
    const subjects = new Set();

    const takeSubject = (subject) => {
      const key = subject.toLowerCase();

      if (subjects.has(key) || subjects.size >= MAX_MARKERS) return false;

      subjects.add(key);
      return true;
    };

    const visit = (node) => {
      if (!node.children) return;

      node.children = node.children.flatMap((child) => {
        if (
          child.type === "paragraph" &&
          child.children.some(
            (item) => item.type === "text" && item.value.includes("[")
          )
        ) {
          return splitParagraph(child, takeSubject);
        }

        visit(child);
        return [child];
      });
    };

    visit(tree);
  };
}
