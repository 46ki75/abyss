use std::collections::HashSet;

use serde_json::{Value, json};

use super::*;

fn text(content: &str) -> Value {
    json!({"type":"text", "text":{"content":content}, "plain_text":content})
}

fn block(id: &str, kind: &str, payload: Value) -> Value {
    json!({"object":"block", "id":id, "type":kind, (kind):payload})
}

fn label(id: &str, kind: &str, content: &str) -> Value {
    block(id, kind, json!({"rich_text":[text(content)]}))
}

fn render(pages: Value) -> Value {
    let tree = nia::fetch_tree_blocking(
        |parent, _| {
            let mut children = pages[parent].clone();
            for child in children.as_array_mut().expect("fixture page") {
                let id = child["id"].as_str().expect("block ID");
                child["has_children"] = json!(pages.get(id).is_some());
            }
            serde_json::from_value(json!({"results":children, "has_more":false}))
        },
        "page",
    )
    .expect("valid synthetic tree");
    let result = sections(&tree);
    for spec in [&result.front, &result.back, &result.explanation] {
        assert_eq!(spec.root, "root");
        let mut visited = HashSet::new();
        let mut stack = vec![spec.root];
        while let Some(id) = stack.pop() {
            assert!(visited.insert(id), "duplicate or cyclic reference: {id}");
            let element = &spec.elements[id];
            for group in element.children.iter().chain(element.slots.values()) {
                stack.extend(group.iter().map(String::as_str));
            }
        }
        assert_eq!(visited.len(), spec.elements.len(), "unreachable elements");
    }
    serde_json::to_value(result).expect("serialize sections")
}

#[test]
fn empty_sections_have_only_the_root_column() {
    let empty =
        json!({"root":"root", "elements":{"root":{"type":"Column", "props":{}, "children":[]}}});
    assert_eq!(
        render(json!({"page":[]})),
        json!({"front":empty, "back":empty, "explanation":empty})
    );
}

#[test]
fn only_top_level_h1_markers_switch_sections_and_their_children_stay_in_order() {
    let result = render(json!({
        "page":[
            label("intro", "paragraph", "Before markers"),
            label("front", "heading_1", " FRONT "),
            label("question", "paragraph", "Question"),
            // The Kelvin sign lowercases to k in JavaScript.
            block("back", "heading_1", json!({"rich_text":[text(" B"), text("aC\u{212a}\n")], "is_toggleable":true})),
            label("nested", "toggle", "Nested"),
            label("h2", "heading_2", "front"),
            label("notes", "heading_1", "Notes"),
            label("explain", "heading_1", "explanation"),
            label("answer", "paragraph", "Because"),
            label("again", "heading_1", "\u{feff}front"),
            label("hint", "paragraph", "Hint")
        ],
        "back":[label("inner", "heading_1", "explanation"), label("first", "paragraph", "First")],
        "nested":[label("inside", "paragraph", "Nested"), label("second", "heading_1", "front")]
    }));
    let front = &result["front"]["elements"];
    let back = &result["back"]["elements"];
    let explanation = &result["explanation"]["elements"];
    assert_eq!(
        front["root"]["children"],
        json!(["intro", "question", "hint"])
    );
    assert_eq!(
        back["root"]["children"],
        json!(["inner", "first", "nested", "h2", "notes"])
    );
    assert_eq!(back["nested"]["children"], json!(["inside", "second"]));
    assert_eq!(back["inside"]["type"], "Paragraph");
    assert_eq!(back["h2"]["props"]["level"], 2);
    assert_eq!(back["notes"]["props"]["level"], 1);
    assert_eq!(explanation["root"]["children"], json!(["answer"]));
}

#[test]
fn returning_to_a_section_does_not_continue_an_earlier_numbered_list() {
    let result = render(json!({"page":[
        label("first", "numbered_list_item", "First"),
        label("answer", "heading_1", "Back"),
        label("question", "heading_1", "Front"),
        label("restart", "numbered_list_item", "New list")
    ]}));
    let front = &result["front"]["elements"];
    assert_eq!(
        front["root"]["children"].as_array().expect("lists").len(),
        2
    );
}

#[test]
fn nested_blocks_are_not_placed_inside_heading_or_paragraph_html() {
    let result = render(json!({
        "page":[label("heading", "heading_3", "Notes")],
        "heading":[label("paragraph", "paragraph", "Details")],
        "paragraph":[block("line", "divider", json!({}))]
    }));
    let elements = &result["front"]["elements"];
    for (id, body, nested) in [
        ("heading", "Heading", "paragraph"),
        ("paragraph", "Paragraph", "line"),
    ] {
        let wrapper = &elements[id];
        assert_eq!(wrapper["type"], "Column");
        let first = wrapper["children"][0].as_str().expect("text body");
        assert_eq!(elements[first]["type"], body);
        assert_eq!(wrapper["children"][1], nested);
    }
    assert_eq!(elements["line"]["type"], "Divider");
}

#[test]
fn marker_text_excludes_links_but_includes_equation_source() {
    let mut linked = text("Back");
    linked["href"] = json!("/notes");
    let result = render(json!({"page":[
        block("link", "heading_1", json!({"rich_text":[linked]})),
        block("math", "heading_1", json!({"rich_text":[
            text("Back"), {"type":"equation", "plain_text":"x", "equation":{"expression":"x"}}
        ]})),
        label("body", "paragraph", "Question")
    ]}));
    assert_eq!(
        result["front"]["elements"]["root"]["children"],
        json!(["link", "math", "body"])
    );
}

#[test]
fn keeps_the_deepest_descendant_at_the_request_limit() {
    let mut pages = json!({});
    let mut parent = String::from("page");
    for i in 0..100 {
        let id = format!("toggle-{i}");
        pages[&parent] = json!([label(&id, "toggle", "Nested")]);
        parent = id;
    }
    let result = render(pages);
    assert_eq!(result["front"]["elements"]["toggle-99"]["type"], "Toggle");
}

#[test]
fn keeps_paragraph_highlights_callout_icons_and_diagrams() {
    let result = render(json!({"page":[
        block("highlight", "paragraph", json!({"rich_text":[text("Example")],"color":"yellow_background"})),
        block("blue", "paragraph", json!({"rich_text":[text("Note")], "color":"blue"})),
        block("warning", "callout", json!({"rich_text":[text("See also")], "color":"pink_background",
            "icon":{"type":"icon", "icon":{"name":"book", "color":"light_gray"}}})),
        block("diagram", "code", json!({"language":"mermaid", "rich_text":[text("graph LR; A-->B;")]}))
    ]}));
    let elements = &result["front"]["elements"];
    assert_eq!(
        elements["highlight"]["props"]["backgroundColor"],
        "var(--elmethis-color-notion-yellow-surface)"
    );
    assert_eq!(
        elements["blue"]["props"]["color"],
        "var(--elmethis-color-notion-blue)"
    );
    assert_eq!(
        elements["warning"]["props"],
        json!({"color":"magenta", "variant":"filled", "icon":{
            "kind":"image", "alt":"book", "src":"https://app.notion.com/icons/book_lightgray.svg"
        }})
    );
    assert_eq!(elements["diagram"]["type"], "Mermaid");
}

#[test]
fn preserves_rich_task_labels_and_nested_content() {
    let mut link = text("Notes");
    link["href"] = json!("/notes");
    let mut bold = text("Read ");
    bold["annotations"] = json!({"bold":true});
    let result = render(json!({
        "page":[
            label("item", "bulleted_list_item", "Steps"),
            block("done", "to_do", json!({"checked":true,"rich_text":[bold,link]})),
            block("later", "to_do", json!({"checked":false,"rich_text":[text("Review")]}))
        ],
        "done":[label("detail", "paragraph", "Detail")]
    }));
    let elements = &result["front"]["elements"];
    let list = elements["root"]["children"][0].as_str().expect("list");
    assert_eq!(elements[list]["children"], json!(["item", "done", "later"]));
    let children = &elements["done"]["children"];
    let run = |i: usize| &elements[children[i].as_str().expect("inline run")];
    assert_eq!(run(0)["props"]["text"], "☑ ");
    assert_eq!(run(1)["props"]["decoration"], json!(["bold"]));
    assert_eq!(run(2)["props"]["href"], "/notes");
    assert_eq!(children[3], "detail");
    let unchecked = elements["later"]["children"][0].as_str().expect("marker");
    assert_eq!(elements[unchecked]["props"]["text"], "☐ ");
}

#[test]
fn matches_the_chromium_renderer_fixture() {
    let mut variable = text("x");
    variable["annotations"] = json!({"bold":true});
    let mut link = text(" Details");
    link["href"] = json!("/notes");
    let result = render(json!({
        "page":[
            block("question", "paragraph", json!({"rich_text":[
                text("Find "), variable,
                {"type":"equation", "equation":{"expression":"x^2=4"}, "plain_text":"x^2=4"}, link
            ]})),
            block("hint", "heading_3", json!({"is_toggleable":true, "rich_text":[text("Hint")]})),
            label("back", "heading_1", "Back"),
            label("solutions", "heading_2", "Solutions"),
            label("reveal", "toggle", "Show roots"),
            label("explain", "heading_1", "Explanation"),
            label("reason", "quote", "Square each value."),
            block("check", "code", json!({"language":"text", "rich_text":[text("2 * 2"), text(" = 4")], "caption":[text("Check")]})),
            block("values", "table", json!({"table_width":2, "has_column_header":true, "has_row_header":true})),
            block("tabs", "tab", json!({}))
        ],
        "hint":[label("clue", "paragraph", "Take the square root.")],
        "tabs":[label("one", "paragraph", "Question"), label("two", "paragraph", "Answer")],
        "one":[label("prompt", "paragraph", "Check the sign.")],
        "two":[label("answer", "paragraph", "Both are positive.")],
        "reveal":[label("positive", "numbered_list_item", "x = 2"), label("negative", "numbered_list_item", "x = -2")],
        "values":[
            block("labels", "table_row", json!({"cells":[[text("Root")], [text("Square")]]})),
            block("values-row", "table_row", json!({"cells":[[text("2")], [text("4")]]}))
        ]
    }));
    assert_eq!(result["front"]["elements"]["hint"]["type"], "Toggle");
    assert_eq!(
        result["explanation"]["elements"]["tabs"]["type"],
        "ContentTabs"
    );
    let expected: Value = serde_json::from_str(include_str!("../../../tests/fixtures/anki.json"))
        .expect("valid Anki fixture");
    assert_eq!(result, expected);
}

#[test]
fn preserves_safe_media_but_never_emits_unsafe_or_unresolved_sources() {
    let external = |url: &str| json!({"type":"external", "external":{"url":url}});
    let hosted = json!({
        "type":"file",
        "file":{"url":"https://example.org/a?x=1%2B2", "expiry_time":"2026-01-01T00:00:00Z"},
        "caption":[text("Example")]
    });
    let mut unsafe_link = text("Text only");
    unsafe_link["href"] = json!("javascript:bad");
    let result = render(json!({"page":[
        block("image", "image", hosted.clone()),
        block("audio", "audio", external("https://example.org/sample.mp3")),
        block("video", "video", external("http://example.org/sample.mp4")),
        block("pdf", "pdf", hosted),
        block("site", "embed", json!({"url":"https://example.org/docs"})),
        block("bad", "image", external("javascript:bad")),
        block("inline", "video", external("data:text/html,bad")),
        block("upload", "file", json!({"type":"file_upload", "file_upload":{"id":"pending"}})),
        block("local", "bookmark", json!({"url":"file:///etc/example"})),
        block("callout", "callout", json!({"rich_text":[unsafe_link], "icon":external("javascript:bad")}))
    ]}));
    let elements = &result["front"]["elements"];
    assert_eq!(
        elements["image"],
        json!({"type":"BlockImage", "props":{"src":"https://example.org/a?x=1%2B2", "caption":"Example"}})
    );
    assert_eq!(elements["audio"]["type"], "Audio");
    assert_eq!(elements["video"]["type"], "Video");
    assert_eq!(elements["pdf"]["type"], "File");
    assert_eq!(elements["site"]["type"], "Bookmark");
    for id in ["bad", "inline", "upload", "local"] {
        assert_eq!(elements[id], json!({"type":"Unsupported", "props":{}}));
    }
    assert!(elements["callout"]["props"].get("icon").is_none());
    assert!(!result.to_string().contains("javascript:"));
    assert!(result.to_string().contains("Text only"));
}

#[test]
fn nested_lists_and_unknown_blocks_keep_their_contents_without_key_collisions() {
    let result = render(json!({
        "page":[
            label("root", "bulleted_list_item", "One"),
            label(":0", "bulleted_list_item", "Two"),
            label("count", "numbered_list_item", "Three"),
            block("future", "new_kind", json!({}))
        ],
        "root":[label("nested", "numbered_list_item", "Subitem")],
        "future":[block("formula", "equation", json!({"expression":"a+b"}))]
    }));
    let elements = &result["front"]["elements"];
    let children = elements["root"]["children"]
        .as_array()
        .expect("root children");
    assert_eq!(children.len(), 3);
    let bullets = &elements[children[0].as_str().expect("bullet list")];
    assert_eq!(bullets["props"]["style"], "unordered");
    assert_eq!(bullets["children"].as_array().expect("items").len(), 2);
    assert_eq!(elements["nested"]["type"], "ListItem");
    assert_eq!(
        elements[children[1].as_str().expect("numbered list")]["props"]["style"],
        "ordered"
    );
    let fallback = elements["future"]["children"][0]
        .as_str()
        .expect("fallback");
    assert_eq!(elements[fallback]["type"], "Unsupported");
    assert_eq!(elements["future"]["children"][1], "formula");
    assert_eq!(elements["formula"]["type"], "Katex");
}
