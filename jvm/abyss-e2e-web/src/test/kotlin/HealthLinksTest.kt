import com.google.gson.JsonParser
import com.microsoft.playwright.Page
import com.microsoft.playwright.Playwright
import com.microsoft.playwright.PlaywrightException
import com.microsoft.playwright.Route
import com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat
import com.microsoft.playwright.options.AriaRole
import org.junit.jupiter.api.Assertions.assertEquals
import org.junit.jupiter.params.ParameterizedTest
import org.junit.jupiter.params.provider.CsvSource

class HealthLinksTest {
    @ParameterizedTest(name = "{0} health link")
    @CsvSource("Node.js, node", "Rust, rust")
    fun followHealthLink(label: String, service: String) {
        val base = (System.getenv("BASE_URL") ?: "http://127.0.0.1:3000").trimEnd('/')
        val target = "$base/api/$service/health"

        Playwright.create().use { playwright ->
            playwright.chromium().launch().use { browser ->
                val page = browser.newPage()
                authenticatePreview(page, base)
                assertEquals(200, page.navigate("$base/")?.status())
                val heading = Page.GetByRoleOptions().setName("Abyss").setLevel(1)
                assertThat(page.getByRole(AriaRole.HEADING, heading)).isVisible()

                val response = page.waitForResponse(target) {
                    page.getByRole(AriaRole.LINK, Page.GetByRoleOptions().setName(label)).click()
                }
                assertThat(page).hasURL(target)
                assertEquals(200, response.status())
                assertEquals(
                    JsonParser.parseString("""{"service":"$service","status":"ok"}"""),
                    JsonParser.parseString(response.text()),
                )
            }
        }
    }

    private fun authenticatePreview(page: Page, base: String) {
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
