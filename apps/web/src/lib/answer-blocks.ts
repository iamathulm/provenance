/** An answer's text as blocks the page can draw: prose, lists and tables. No HTML, no library. */
export type AnswerBlock =
  | { type: "paragraph"; text: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "table"; header: string[]; rows: string[][] };

const ITEM = /^\s*(?:[-*•+]|\d{1,3}[.)])\s+(\S.*)$/;
const ORDERED = /^\s*\d{1,3}[.)]\s/;
const ROW = /^\s*\|.*\|\s*$/;
const RULE = /^\s*\|?\s*:?-{3,}:?\s*(?:\|\s*:?-{3,}:?\s*)*\|?\s*$/;
const MARKER_GROUP = /\[\s*(S\d+(?:\s*[,;]\s*S\d+)*)\s*\]/g;

function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, "")
    .replace(/\|$/, "")
    .split("|")
    .map((cell) => cell.trim());
}

/** Reads what is there: a half-streamed answer gives a half-drawn block, never an error. */
export function parseAnswer(text: string): AnswerBlock[] {
  const blocks: AnswerBlock[] = [];
  const lines = text.split("\n");
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length > 0) blocks.push({ type: "paragraph", text: paragraph.join(" ") });
    paragraph = [];
  };
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();
    if (!line) {
      flush();
      continue;
    }
    if (ROW.test(line) && RULE.test((lines[index + 1] ?? "").trim())) {
      flush();
      const rows: string[][] = [];
      index += 2;
      while (index < lines.length && ROW.test(lines[index].trim())) rows.push(cells(lines[index++]));
      index--; // the loop adds one
      blocks.push({ type: "table", header: cells(line), rows });
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      const ordered = ORDERED.test(line);
      const last = blocks.at(-1);
      if (last?.type === "list" && last.ordered === ordered) last.items.push(item[1].trim());
      else blocks.push({ type: "list", ordered, items: [item[1].trim()] });
      continue;
    }
    const open = blocks.at(-1);
    if (paragraph.length === 0 && open?.type === "list" && lines[index].startsWith("  ")) {
      open.items[open.items.length - 1] += ` ${line}`; // a wrapped list item
      continue;
    }
    paragraph.push(line);
  }
  flush();
  return blocks;
}

/** Source ids in the order the text first cites them, each once. */
export function citedOrder(text: string): string[] {
  const ids: string[] = [];
  for (const match of text.matchAll(MARKER_GROUP)) {
    for (const id of match[1].split(/[,;]/)) {
      if (!ids.includes(id.trim())) ids.push(id.trim());
    }
  }
  return ids;
}
