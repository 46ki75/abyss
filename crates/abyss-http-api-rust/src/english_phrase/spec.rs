use std::collections::BTreeMap;

use nia::{RichText, elmethis::Component};
use serde::Serialize;
use utoipa::ToSchema;

use crate::json_render::{Element, text_block};
use schema::PhraseElement;

/// Flat JSON Render spec for the Elmethis block catalog.
/// Import `@elmethis/core/tokens.css` from version 0.27.0 or later for Notion text and highlight colors.
#[derive(Serialize, ToSchema)]
pub(super) struct PhraseSpec {
    root: &'static str,
    #[schema(value_type = BTreeMap<String, PhraseElement>)]
    elements: BTreeMap<String, Element>,
}

impl PhraseSpec {
    pub(super) fn new(page: &str, property: &str, fragments: &[RichText]) -> Self {
        let mut spec = Self {
            root: "root",
            elements: BTreeMap::new(),
        };
        let body = text_block(
            Component::Paragraph(Default::default()),
            fragments,
            |index, element| {
                let suffix = if element.children.is_some() {
                    "/paragraph"
                } else {
                    ""
                };
                let key = format!("{page}::{property}/{index}{suffix}");
                spec.elements.insert(key.clone(), element);
                key
            },
        );
        spec.elements.insert(page.into(), body);
        spec.elements.insert(
            spec.root.into(),
            Element::parent(Component::Column(Default::default()), vec![page.into()]),
        );
        spec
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
