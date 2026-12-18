use std::collections::BTreeMap;

use nia::{ColorPreset, RichText, convert_rich_texts_with_preset, elmethis::Component};
use serde::Serialize;
use utoipa::ToSchema;

use schema::PhraseElement;

/// Flat JSON Render spec for the Elmethis block catalog.
#[derive(Serialize, ToSchema)]
pub(super) struct PhraseSpec {
    root: &'static str,
    #[schema(value_type = BTreeMap<String, PhraseElement>)]
    elements: BTreeMap<String, Element>,
}

#[derive(Serialize)]
struct Element {
    #[serde(flatten)]
    component: Component,
    #[serde(skip_serializing_if = "Option::is_none")]
    children: Option<Vec<String>>,
}

impl Element {
    fn paragraph(children: Vec<String>) -> Self {
        Self {
            component: Component::Paragraph(Default::default()),
            children: Some(children),
        }
    }
}

impl PhraseSpec {
    pub(super) fn new(page: &str, property: &str, fragments: &[RichText]) -> Self {
        let mut spec = Self {
            root: "root",
            elements: BTreeMap::new(),
        };
        let mut blocks = Vec::new();
        let mut inline = Vec::new();
        // Keep phrase colors usable without an Elmethis token stylesheet.
        let runs = convert_rich_texts_with_preset(fragments, ColorPreset::CssNames);
        for (index, component) in runs.into_iter().enumerate() {
            let key = format!("{page}::{property}/{index}");
            // Katex renders a <div> that closes a <p>. Only blocks belong directly
            // in a Row: its flex gap would otherwise separate runs inside a word.
            if matches!(component, Component::Katex(_)) {
                spec.flush_paragraph(&mut blocks, &mut inline);
                blocks.push(key.clone());
            } else {
                inline.push(key.clone());
            }
            spec.elements.insert(
                key,
                Element {
                    component,
                    children: None,
                },
            );
        }
        let body = if blocks.is_empty() {
            Element::paragraph(inline)
        } else {
            spec.flush_paragraph(&mut blocks, &mut inline);
            Element {
                component: Component::Row(Default::default()),
                children: Some(blocks),
            }
        };
        spec.elements.insert(page.into(), body);
        spec.elements.insert(
            spec.root.into(),
            Element {
                component: Component::Column(Default::default()),
                children: Some(vec![page.into()]),
            },
        );
        spec
    }

    fn flush_paragraph(&mut self, blocks: &mut Vec<String>, inline: &mut Vec<String>) {
        if let Some(first) = inline.first() {
            let key = format!("{first}/paragraph");
            self.elements
                .insert(key.clone(), Element::paragraph(std::mem::take(inline)));
            blocks.push(key);
        }
    }
}

#[expect(
    dead_code,
    reason = "Nia serializes the components but does not implement ToSchema"
)]
mod schema {
    use utoipa::ToSchema;

    #[derive(ToSchema)]
    #[serde(tag = "type", deny_unknown_fields)]
    pub(super) enum PhraseElement {
        Column {
            #[schema(inline)]
            props: EmptyProps,
            children: Vec<String>,
        },
        Paragraph {
            #[schema(inline)]
            props: EmptyProps,
            children: Vec<String>,
        },
        /// Phrases containing display math use a row instead of a paragraph.
        Row {
            #[schema(inline)]
            props: EmptyProps,
            children: Vec<String>,
        },
        RichText {
            #[schema(inline)]
            props: TextProps,
        },
        LinkText {
            #[schema(inline)]
            props: LinkProps,
        },
        Icon {
            #[schema(inline)]
            props: IconProps,
        },
        Katex {
            #[schema(inline)]
            props: KatexProps,
        },
    }

    #[derive(ToSchema)]
    #[serde(deny_unknown_fields)]
    pub(super) struct EmptyProps {}

    #[derive(ToSchema)]
    #[serde(deny_unknown_fields, rename_all = "camelCase")]
    pub(super) struct TextProps {
        text: String,
        #[schema(required = false)]
        decoration: Vec<String>,
        #[schema(required = false)]
        color: String,
        #[schema(required = false)]
        background_color: String,
    }

    #[derive(ToSchema)]
    #[serde(deny_unknown_fields)]
    pub(super) struct LinkProps {
        text: String,
        /// HTTP(S) URL or relative reference.
        href: String,
    }

    #[derive(ToSchema)]
    #[serde(deny_unknown_fields)]
    pub(super) struct IconProps {
        src: String,
        alt: String,
    }

    #[derive(ToSchema)]
    #[serde(deny_unknown_fields)]
    pub(super) struct KatexProps {
        expression: String,
    }
}
