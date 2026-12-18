use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

/// A Notion rich-text fragment. Equations and emoji can display differently from `plain_text`.
#[derive(Clone, Deserialize)]
pub struct RichText {
    pub(super) plain_text: String,
    href: Option<String>,
    #[serde(default)]
    annotations: Annotations,
    #[serde(flatten)]
    kind: Kind,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Kind {
    Text,
    Equation { equation: Equation },
    Mention { mention: Mention },
}

#[derive(Clone, Deserialize)]
struct Equation {
    expression: String,
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
enum Mention {
    CustomEmoji {
        custom_emoji: Emoji,
    },
    #[serde(other)]
    Other,
}

#[derive(Clone, Deserialize)]
struct Emoji {
    name: String,
    url: String,
}

#[derive(Clone, Default, Deserialize)]
#[serde(default)]
struct Annotations {
    bold: bool,
    italic: bool,
    underline: bool,
    strikethrough: bool,
    code: bool,
    color: String,
}

#[derive(Serialize, ToSchema)]
pub(super) struct PhraseSurface {
    root: &'static str,
    components: BTreeMap<String, PhraseComponent>,
}

#[derive(Serialize, ToSchema)]
#[serde(tag = "component")]
enum PhraseComponent {
    Column {
        id: String,
        children: Vec<String>,
    },
    Paragraph {
        id: String,
        children: Vec<String>,
    },
    RichText {
        id: String,
        text: String,
        #[serde(skip_serializing_if = "Vec::is_empty")]
        decoration: Vec<&'static str>,
        #[serde(skip_serializing_if = "Option::is_none")]
        color: Option<&'static str>,
    },
    LinkText {
        id: String,
        text: String,
        href: String,
    },
    Icon {
        id: String,
        src: String,
        alt: String,
    },
}

impl PhraseSurface {
    pub(super) fn new(page: &str, property: &str, fragments: Vec<RichText>) -> Self {
        let root = "root";
        let mut components = BTreeMap::new();
        let mut children = Vec::with_capacity(fragments.len());
        for (index, fragment) in fragments.into_iter().enumerate() {
            // Match n2a2ui's property-scoped child IDs, even for repeated fragments.
            let id = format!("{page}::{property}/{index}");
            components.insert(id.clone(), fragment.into_component(id.clone()));
            children.push(id);
        }
        components.insert(
            page.into(),
            PhraseComponent::Paragraph {
                id: page.into(),
                children,
            },
        );
        components.insert(
            root.into(),
            PhraseComponent::Column {
                id: root.into(),
                children: vec![page.into()],
            },
        );
        Self { root, components }
    }
}

impl RichText {
    fn into_component(self, id: String) -> PhraseComponent {
        let (text, is_equation) = match self.kind {
            Kind::Mention {
                mention: Mention::CustomEmoji { custom_emoji },
            } => {
                return PhraseComponent::Icon {
                    id,
                    src: custom_emoji.url,
                    alt: custom_emoji.name,
                };
            }
            Kind::Equation { equation } => (equation.expression, true),
            _ => (self.plain_text, false),
        };
        if let Some(href) = self.href {
            return PhraseComponent::LinkText { id, text, href };
        }
        let style = self.annotations;
        let decoration = [
            (style.bold, "bold"),
            (style.italic, "italic"),
            (style.underline, "underline"),
            (style.strikethrough, "strikethrough"),
            (style.code, "code"),
            (is_equation, "katex"),
        ]
        .into_iter()
        .filter_map(|(enabled, name)| enabled.then_some(name))
        .collect();
        // n2a2ui's foreground palette differs from bookmark tags. Background colors are omitted.
        let color = match style.color.as_str() {
            "blue" => Some("#6987b8"),
            "brown" => Some("#8b4c3f"),
            "gray" => Some("#868e9c"),
            "green" => Some("#59b57c"),
            "orange" => Some("#bf7e71"),
            "pink" => Some("#c9699e"),
            "purple" => Some("#9771bd"),
            "red" => Some("#b36472"),
            "yellow" => Some("#b8a36e"),
            _ => None,
        };
        PhraseComponent::RichText {
            id,
            text,
            decoration,
            color,
        }
    }
}
