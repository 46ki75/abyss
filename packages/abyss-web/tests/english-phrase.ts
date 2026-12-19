import type { components } from "../src/openapi/schema";

export function phrase(
  id: string,
  text: string,
): components["schemas"]["EnglishPhraseResponse"] {
  return {
    id,
    text,
    description: `Private title ${id}`,
    tts: null,
    url: `https://notion.test/${id}`,
    spec: {
      root: "root",
      elements: {
        root: { type: "Column", props: {}, children: [id] },
        [id]: { type: "Paragraph", props: {}, children: ["word"] },
        word: { type: "RichText", props: { text, decoration: ["bold"] } },
      },
    },
  };
}
