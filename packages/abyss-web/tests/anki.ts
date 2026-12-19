import type { components } from "../src/openapi/schema";

export function card(
  id: number,
  due = true,
): components["schemas"]["AnkiResponse"] {
  const page_id = `00000000-0000-4000-8000-${String(id).padStart(12, "0")}`;
  return {
    page_id,
    title: `Private title ${id}`,
    description: null,
    tags: [],
    url: `https://notion.test/${page_id}`,
    ease_factor: 2.5,
    repetition_count: 0,
    is_due: due,
    is_review_required: false,
    in_trash: false,
    created_at: "2025-01-01T00:00:00Z",
    updated_at: "2025-01-01T00:00:00Z",
    next_review_at: "2025-01-01T00:00:00Z",
  };
}

function section(text: string): components["schemas"]["AnkiSpec"] {
  return {
    root: "root",
    elements: {
      root: { type: "Column", props: {}, children: ["line"] },
      line: { type: "Paragraph", props: {}, children: ["word"] },
      word: { type: "RichText", props: { text, decoration: ["bold"] } },
    },
  };
}

export function blocks(
  question = "Question",
  answer = "Answer text",
): components["schemas"]["AnkiBlocks"] {
  return {
    front: section(question),
    back: section(answer),
    explanation: section("Reason"),
  };
}
