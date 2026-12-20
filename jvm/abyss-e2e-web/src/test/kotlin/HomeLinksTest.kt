import com.google.gson.JsonObject
import com.google.gson.JsonParser
import com.microsoft.playwright.APIResponse
import com.microsoft.playwright.Browser
import com.microsoft.playwright.Locator
import com.microsoft.playwright.Page
import com.microsoft.playwright.Playwright
import com.microsoft.playwright.PlaywrightException
import com.microsoft.playwright.Route
import com.microsoft.playwright.assertions.LocatorAssertions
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
    private val isPreview = base.matches(Regex("""https://abyss-[a-z0-9]{9}-46ki75s-projects\.vercel\.app"""))
    private val previewToken = System.getenv("ABYSS_PREVIEW_OIDC_TOKEN")?.also {
        require(isPreview) { "Refusing to send the OIDC token outside an Abyss deployment" }
    }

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
    fun navigateWithoutReloading() = withHomePage { page ->
        // A prerendered link works before hydration too, but needs a new document.
        assertThat(page.getByRole(AriaRole.SEARCHBOX)).isVisible()
        val header = page.getByRole(AriaRole.BANNER)
        header.evaluate("element => element.dataset.mounted = 'yes'")
        fun checkPage(label: String, path: String, title: String) {
            assertThat(page).hasURL("$base$path")
            assertThat(page).hasTitle(title)
            assertThat(headerLink(page, label)).hasAttribute("aria-current", "page")
            assertThat(header.locator("[aria-current=page]")).hasCount(1)
            assertThat(header).hasAttribute("data-mounted", "yes")
        }

        headerLink(page, "English phrases").press("Enter")
        checkPage("English phrases", "/english-phrase/", "English phrases | Abyss")
        assertThat(page.getByText("Good morning!")).isVisible()
        headerLink(page, "Anki").click()
        checkPage("Anki", "/anki/", "Anki | Abyss")
        val referrer = page.locator("meta[name=referrer]")
        val question = page.getByText("What is the capital of France?")
        assertThat(referrer).hasAttribute("content", "no-referrer")
        assertThat(question).isVisible()
        var repeatReads = 0
        page.onRequest { if (it.url().startsWith("$base/api/rust/")) repeatReads++ }
        page.goBack()
        checkPage("English phrases", "/english-phrase/", "English phrases | Abyss")
        assertThat(question).hasCount(0)
        assertThat(referrer).hasCount(0)
        assertThat(page.getByText("Good morning!")).isVisible()
        page.goForward()
        checkPage("Anki", "/anki/", "Anki | Abyss")
        assertThat(referrer).hasAttribute("content", "no-referrer")
        assertThat(question).isVisible()
        headerLink(page, "Bookmarks").click()
        checkPage("Bookmarks", "/", "Abyss")
        assertThat(page.getByRole(AriaRole.SEARCHBOX)).isVisible()
        assertEquals(0, repeatReads)
    }

    @Test
    fun practiceEnglishPhrases() = withHomePage { page ->
        assertThat(headerLink(page, "Bookmarks")).hasAttribute("aria-current", "page")
        val link = headerLink(page, "English phrases")
        link.click()
        assertThat(link).hasAttribute("aria-current", "page")
        val reference = page.getByRole(AriaRole.REGION, Page.GetByRoleOptions().setName("Reference text"))
        assertThat(reference).hasText("Good morning!")
        val autoplay = page.getByRole(AriaRole.CHECKBOX, Page.GetByRoleOptions().setName("Autoplay recording"))
        autoplay.uncheck()
        page.keyboard().press("ArrowRight")
        assertThat(reference).hasText("Good night!")
        assertThat(autoplay).not().isChecked()
        page.getByRole(AriaRole.BUTTON, Page.GetByRoleOptions().setName("Next phrase")).click()
        assertThat(reference).hasText("Good morning!")
        headerLink(page, "Bookmarks").click()
        assertThat(page.getByRole(AriaRole.REGION, Page.GetByRoleOptions().setName("Bookmarks"))).isVisible()
    }

    @Test
    fun reviewAnkiCard() = withHomePage { page ->
        assertThat(page.getByRole(AriaRole.SEARCHBOX)).isVisible()
        val link = headerLink(page, "Anki")
        assertThat(link).hasAttribute("href", "/anki/")
        link.click()
        assertThat(page).hasURL("$base/anki/")
        assertThat(page).hasTitle("Anki | Abyss")
        assertThat(link).hasAttribute("aria-current", "page")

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
    fun revealFirstAnkiAnswer() {
        val loopback = Regex("""https?://(?:127\.0\.0\.1|localhost|\[::1])(?::[0-9]{1,5})?""")
        require(isPreview || base.matches(loopback)) { "Anki reads require an Abyss deployment or loopback" }

        var stage = "loading a nonempty Anki queue and its first card"
        try {
            withPage { page ->
                val (reviewer, blocks) = openFirstAnkiCard(page)
                stage = "checking the Anki reviewer"
                fun named(name: String) = Locator.GetByRoleOptions().setName(name).setExact(true)
                fun section(name: String) = reviewer.getByRole(AriaRole.REGION, named(name))
                fun checkSection(name: String) {
                    val region = section(name)
                    assertThat(region).isVisible()
                    checkParagraphs(region, blocks[name.lowercase()].asJsonObject)
                }
                val actions = reviewer.getByRole(AriaRole.GROUP, named("Review actions"))
                val show = actions.getByRole(AriaRole.BUTTON, named("Show answer"))
                checkSection("Front")
                assertThat(show).isEnabled()
                assertThat(section("Back")).hasCount(0)
                assertThat(section("Explanation")).hasCount(0)

                stage = "revealing the first Anki answer"
                show.click()
                checkSection("Back")
                checkSection("Explanation")
            }
        } catch (_: Throwable) {
            // Even assertion failures and suppressed close errors can contain private DOM, URLs or headers.
            throw AssertionError("Failed while $stage")
        }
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

    private fun headerLink(page: Page, label: String) =
        page.getByRole(AriaRole.BANNER)
            .getByRole(AriaRole.NAVIGATION, Locator.GetByRoleOptions().setName("Main"))
            .getByRole(AriaRole.LINK, Locator.GetByRoleOptions().setName(label).setExact(true))

    private fun apiLinks(page: Page) =
        page.getByRole(AriaRole.NAVIGATION, Page.GetByRoleOptions().setName("API resources"))

    private fun withPage(test: (Page) -> Unit) {
        Playwright.create().use { playwright ->
            playwright.chromium().launch().use { browser ->
                val page = browser.newPage(Browser.NewPageOptions().setServiceWorkers(ServiceWorkerPolicy.BLOCK))
                test(page)
            }
        }
    }

    private fun withHomePage(test: (Page) -> Unit) = withPage { page ->
        if (previewToken != null) page.route("$base/**") { proxyRead(it) }
        // Register last so the mocked journeys never fetch private records or their favicons.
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

    private val ankiUrl = "$base/api/rust/anki"
    private val cardId = "00000000-0000-4000-8000-000000000001"
    private val cardUrl = "$ankiUrl/$cardId"

    // Compare text in memory, not in selectors or assertion diffs. Only direct
    // paragraphs are guaranteed to be visible outside disclosures and tabs.
    private fun checkParagraphs(region: Locator, spec: JsonObject) {
        val whitespace = Regex("""\s+""")
        val rendered = region.innerText().replace(whitespace, " ")
        val elements = spec["elements"].asJsonObject
        val root = elements[spec["root"].asString].asJsonObject
        for (key in root["children"].asJsonArray) {
            val block = elements[key.asString].asJsonObject
            if (block["type"].asString != "Paragraph") continue
            for (child in block["children"].asJsonArray) {
                val run = elements[child.asString].asJsonObject
                if (run["type"].asString == "RichText") {
                    val text = run["props"].asJsonObject["text"].asString
                    check(rendered.contains(text.replace(whitespace, " ").trim()))
                }
            }
        }
    }

    private fun openFirstAnkiCard(page: Page): Pair<Locator, JsonObject> {
        val assets = setOf("script", "stylesheet", "font")
        val cards = linkedSetOf<String>()
        var previewUrl: String? = null
        var firstUrl: String? = null
        var nextUrl: String? = null
        class BlocksRead {
            var body: String? = null
        }
        val sections = mutableMapOf<String, BlocksRead>()
        page.context().routeWebSocket("**/*") { it.close() }
        page.context().route("**/*") { route ->
            val request = route.request()
            val url = request.url()
            val type = request.resourceType()
            when {
                type == "document" && url == "$base/anki/" -> proxyRead(route)
                type in assets && url.startsWith("$base/assets/") -> proxyRead(route)
                type != "fetch" -> route.abort()
                url.substringBefore('?') == ankiUrl -> proxyRead(route) { response ->
                    check(response.status() == 200)
                    val queue = JsonParser.parseString(response.text()).asJsonObject
                    for (item in queue["items"].asJsonArray) {
                        val id = item.asJsonObject["page_id"].asString
                        // A rescheduled card takes its last position in the queue.
                        cards.remove(id)
                        cards.add(id)
                    }
                    // Only permit the provisional first card and the final first two.
                    // A duplicate on a later page can change the first card.
                    if (queue["next_cursor"].isJsonNull) {
                        firstUrl = "$ankiUrl/${cards.first()}/blocks"
                        nextUrl = cards.elementAtOrNull(1)?.let { "$ankiUrl/$it/blocks" }
                    } else if (previewUrl == null && cards.isNotEmpty()) {
                        previewUrl = "$ankiUrl/${cards.first()}/blocks"
                    }
                }
                url == previewUrl || url == firstUrl -> {
                    // A newer revision uses the same URL. Select by request order,
                    // not completion order, and only require the final first card.
                    val read = BlocksRead()
                    sections[url] = read
                    proxyRead(route) { response ->
                        if (response.status() == 200) read.body = response.text()
                    }
                }
                url == nextUrl -> proxyRead(route)
                else -> route.abort()
            }
        }
        check(page.navigate("$base/anki/")?.status() == 200)
        val reviewer = page.getByRole(AriaRole.REGION, Page.GetByRoleOptions().setName("Anki").setExact(true))
        // Allow for paginated reads and the client's 52-second blocks deadline.
        val options = LocatorAssertions.HasAttributeOptions().setTimeout(120_000.0)
        assertThat(reviewer).hasAttribute("aria-busy", "false", options)
        val body = checkNotNull(sections[checkNotNull(firstUrl)]?.body)
        return reviewer to JsonParser.parseString(body).asJsonObject
    }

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

    private fun proxyRead(route: Route, inspect: (APIResponse) -> Unit = {}) {
        val request = route.request()
        if (request.method() != "GET" || !request.url().startsWith("$base/")) return route.abort()
        val options = Route.FetchOptions().setMaxRedirects(0).setTimeout(60_000.0)
        if (previewToken != null) {
            options.setHeaders(request.headers() + ("x-vercel-trusted-oidc-idp-token" to previewToken))
        }
        val response = try {
            route.fetch(options)
        } catch (_: PlaywrightException) {
            // Playwright includes request headers in fetch errors and JUnit reports.
            error("Could not fetch from Abyss")
        }
        try {
            // Do not let Chromium follow a redirect outside the route guard either.
            check(response.status() !in 300..399) { "Unexpected redirect from Abyss" }
            inspect(response)
            route.fulfill(Route.FulfillOptions().setResponse(response))
        } finally {
            response.dispose()
        }
    }
}
