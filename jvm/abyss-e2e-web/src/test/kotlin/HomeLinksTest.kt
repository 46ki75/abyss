import com.google.gson.JsonParser
import com.microsoft.playwright.Browser
import com.microsoft.playwright.Locator
import com.microsoft.playwright.Page
import com.microsoft.playwright.Playwright
import com.microsoft.playwright.PlaywrightException
import com.microsoft.playwright.Route
import com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat
import com.microsoft.playwright.options.AriaRole
import com.microsoft.playwright.options.ServiceWorkerPolicy
import java.util.regex.Pattern
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.api.Test
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

class HomeLinksTest {
    private val base = (System.getenv("BASE_URL") ?: "http://127.0.0.1:3000").trimEnd('/')

    @ParameterizedTest(name = "{0} health link")
    @CsvSource("Node.js, node", "Rust, rust")
    fun followHealthLink(label: String, service: String) = withHomePage { page ->
        val target = "$base/api/$service/health"
        val response = page.waitForResponse(target) {
            apiLinks(page).getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName(label)).click()
        }
        assertThat(page).hasURL(target)
        assertEquals(200, response.status())
        assertEquals(
            JsonParser.parseString("""{"service":"$service","status":"ok"}"""),
            JsonParser.parseString(response.text()),
        )
    }

    @Test
    fun switchHomeTheme() = withHomePage { page ->
        val header = page.getByRole(AriaRole.BANNER)
        val main = page.getByRole(AriaRole.MAIN)
        val toggle = header.getByRole(AriaRole.BUTTON)
        // Wait for hydration before activating the prerendered control.
        assertThat(page.getByRole(AriaRole.SEARCHBOX)).isVisible()
        assertThat(toggle).hasAccessibleName("Switch to dark theme")
        toggle.click()
        assertThat(header).hasCSS("color-scheme", "dark")
        assertThat(main).hasCSS("color-scheme", "dark")
        page.reload()
        assertThat(toggle).hasAccessibleName("Switch to light theme")
        toggle.press("Enter")
        assertThat(header).hasCSS("color-scheme", "light")
        assertThat(main).hasCSS("color-scheme", "light")
        assertThat(toggle).isFocused()
    }

    @Test
    fun searchAndRefreshBookmarks() = withHomePage { page ->
        val search = page.getByRole(AriaRole.SEARCHBOX)
        search.fill("compiler")
        val results = page.getByRole(AriaRole.GROUP, Page.GetByRoleOptions().setName("Search results"))
        val hit = results.getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName("Open Rust"))
        assertThat(hit).hasAttribute("href", "https://compiler.test/")
        assertThat(results.getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName("Open SolidJS"))).hasCount(0)

        page.context().route("https://compiler.test/") { route ->
            route.fulfill(Route.FulfillOptions().setContentType("text/html").setBody("Rust"))
        }
        val destination = page.context().waitForPage { search.press("Enter") }
        assertThat(destination).hasURL("https://compiler.test/")
        assertThat(search).hasValue("")
        page.getByRole(AriaRole.BUTTON, Page.GetByRoleOptions().setName("Refresh bookmarks")).click()
        assertThat(page.getByRole(AriaRole.STATUS)).hasText("No bookmarks yet.")
    }

    @Test
    fun practiceEnglishPhrases() = withHomePage { page ->
        page.getByRole(AriaRole.LINK, Page.GetByRoleOptions().setName("English phrases")).click()
        val reference = page.getByRole(AriaRole.REGION, Page.GetByRoleOptions().setName("Reference text"))
        assertThat(reference).hasText("Good morning!")
        val autoplay = page.getByRole(AriaRole.CHECKBOX, Page.GetByRoleOptions().setName("Autoplay recording"))
        autoplay.uncheck()
        page.keyboard().press("ArrowRight")
        assertThat(reference).hasText("Good night!")
        assertThat(autoplay).not().isChecked()
        page.getByRole(AriaRole.BUTTON, Page.GetByRoleOptions().setName("Next phrase")).click()
        assertThat(reference).hasText("Good morning!")
        page.getByRole(AriaRole.LINK, Page.GetByRoleOptions().setName("Bookmarks")).click()
        assertThat(page.getByRole(AriaRole.REGION, Page.GetByRoleOptions().setName("Bookmarks"))).isVisible()
    }

    @Test
    fun reviewAnkiCard() = withHomePage { page ->
        val link = page.getByRole(AriaRole.LINK, Page.GetByRoleOptions().setName("Anki").setExact(true))
        assertThat(link).hasAttribute("href", "/anki/")
        link.click()
        assertThat(page).hasURL("$base/anki/")
        assertThat(page).hasTitle("Anki | Abyss")

        val back = page.getByText("Paris")
        val explanation = page.getByText("The city lies on the Seine.")
        assertThat(page.getByText("What is the capital of France?")).isVisible()
        assertThat(back).hasCount(0)
        assertThat(explanation).hasCount(0)
        page.keyboard().press("Enter")
        assertThat(back).isVisible()
        assertThat(explanation).isVisible()

        val review = page.waitForResponse("$cardUrl/reviews") { page.keyboard().press("s") }
        assertEquals("POST", review.request().method())
        assertEquals(
            JsonParser.parseString("""{"rating":4}"""),
            JsonParser.parseString(review.request().postData()),
        )
        assertThat(page.getByText("Review complete.")).isVisible()
    }

    @Test
    fun useApiReference() = withHomePage { page ->
        val spec = page.waitForResponse("$base/openapi.json") {
            apiLinks(page).getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName("API reference")).click()
        }
        assertEquals(200, spec.status())
        val heading = Page.GetByRoleOptions().setName("Abyss API").setLevel(1)
        assertThat(page.getByRole(AriaRole.HEADING, heading)).isVisible()
        val sidebar = page.getByRole(AriaRole.COMPLEMENTARY)
        for (path in listOf("/api/rust/bookmark", "/api/rust/english-phrase")) {
            assertThat(sidebar.getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName(path))).isVisible()
        }

        sidebar.getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName("/api/node/health")).click()
        val testRequest = Page.GetByRoleOptions().setName("Test Request (get /api/node/health)")
        page.getByRole(AriaRole.BUTTON, testRequest).click()
        val response = page.waitForResponse("$base/api/node/health") {
            page.getByRole(AriaRole.BUTTON, Page.GetByRoleOptions().setName("Send Request")).click()
        }
        assertEquals(200, response.status())
    }

    private fun apiLinks(page: Page) =
        page.getByRole(AriaRole.NAVIGATION, Page.GetByRoleOptions().setName("API resources"))

    private fun withHomePage(test: (Page) -> Unit) {
        Playwright.create().use { playwright ->
            playwright.chromium().launch().use { browser ->
                val page = browser.newPage(Browser.NewPageOptions().setServiceWorkers(ServiceWorkerPolicy.BLOCK))
                authenticatePreview(page)
                // Register last so browser journeys never fetch private records or their favicons.
                var firstLoad = true
                page.route("$base/api/rust/bookmark") { route ->
                    val body = if (firstLoad) bookmarks else "[]"
                    firstLoad = false
                    route.fulfill(Route.FulfillOptions().setContentType("application/json").setBody(body))
                }
                page.route("$base/api/rust/english-phrase") { route ->
                    route.fulfill(Route.FulfillOptions().setContentType("application/json").setBody(phrases))
                }
                mockAnki(page)
                assertEquals(200, page.navigate("$base/")?.status())
                val heading = Page.GetByRoleOptions().setName("Abyss").setLevel(1)
                assertThat(page.getByRole(AriaRole.HEADING, heading)).isVisible()
                test(page)
            }
        }
    }

    private val ankiUrl = "$base/api/rust/anki"
    private val cardId = "00000000-0000-4000-8000-000000000001"
    private val cardUrl = "$ankiUrl/$cardId"

    private fun mockAnki(page: Page) {
        val card = JsonParser.parseString(ankiCard).asJsonObject
        val requests = Pattern.compile("/api/rust/anki")
        // The page mock runs before the Preview proxy. The context guard also covers popups.
        page.context().route(requests) { it.abort() }
        page.route(requests) { route ->
            val request = route.request()
            val url = request.url()
            val body = when {
                request.method() == "GET" && url.substringBefore('?') == ankiUrl ->
                    """{"items":[$card],"next_cursor":null}"""
                request.method() == "GET" && url == "$cardUrl/blocks" -> ankiBlocks
                request.method() == "POST" && url == "$cardUrl/reviews" && card["is_due"].asBoolean -> {
                    card.addProperty("is_due", false)
                    card.addProperty("repetition_count", 1)
                    card.addProperty("next_review_at", "2099-01-01T00:00:00Z")
                    card.toString()
                }
                else -> {
                    route.abort()
                    error("Unexpected Anki request")
                }
            }
            route.fulfill(Route.FulfillOptions().setContentType("application/json").setBody(body))
        }
    }

    private val ankiCard = """
        {
          "page_id":"$cardId","title":"Geography","description":null,"url":"https://notion.test/$cardId",
          "tags":[],"is_due":true,"is_review_required":false,"in_trash":false,
          "ease_factor":2.5,"repetition_count":0,"next_review_at":"2020-01-01T00:00:00Z",
          "created_at":"2020-01-01T00:00:00Z","updated_at":"2020-01-01T00:00:00Z"
        }
    """.trimIndent()

    private val ankiBlocks = """
        {
          "front":${textSpec("question", "What is the capital of France?")},
          "back":${textSpec("answer", "Paris")},
          "explanation":${textSpec("reason", "The city lies on the Seine.")}
        }
    """.trimIndent()

    private fun textSpec(id: String, text: String) = """{"root":"root","elements":{
        "root":{"type":"Column","props":{},"children":["$id"]},
        "$id":{"type":"Paragraph","props":{},"children":["word"]},
        "word":{"type":"RichText","props":{"text":"$text"}}
    }}"""

    private val phrases = listOf("Good morning!", "Good night!").mapIndexed { id, text ->
        """{
          "id":"$id","description":"Example","text":"$text","tts":null,"url":"https://notion.test/$id",
          "spec":${textSpec(id.toString(), text)}
        }"""
    }.joinToString(prefix = "[", postfix = "]")

    private val bookmarks = """
        [
          {"id":"1","name":"SolidJS","url":"https://solid.test/","favicon":null,"tag":null,
           "favorite":true,"nsfw":false,"notion_url":"https://notion.test/1"},
          {"id":"2","name":"Rust","url":"https://compiler.test/","favicon":"🦀","tag":null,
           "favorite":false,"nsfw":false,"notion_url":"https://notion.test/2"}
        ]
    """.trimIndent()

    private fun authenticatePreview(page: Page) {
        val token = System.getenv("ABYSS_PREVIEW_OIDC_TOKEN") ?: return
        require(base.matches(Regex("""https://abyss-[a-z0-9]{9}-46ki75s-projects\.vercel\.app"""))) {
            "Refusing to send the OIDC token outside an Abyss deployment"
        }
        // Trusted Sources checks every request. Never forward the token on redirects.
        page.route("$base/**") { route ->
            val headers = route.request().headers() + ("x-vercel-trusted-oidc-idp-token" to token)
            val options = Route.FetchOptions().setHeaders(headers).setMaxRedirects(0)
            val response = try {
                route.fetch(options)
            } catch (_: PlaywrightException) {
                // Playwright includes request headers in fetch errors and JUnit reports.
                error("Could not fetch ${route.request().url()} from the protected Preview")
            }
            try {
                route.fulfill(Route.FulfillOptions().setResponse(response))
            } finally {
                response.dispose()
            }
        }
    }
}
