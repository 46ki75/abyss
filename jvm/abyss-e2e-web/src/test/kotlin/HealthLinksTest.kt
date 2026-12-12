import com.google.gson.JsonParser
import com.microsoft.playwright.Page
import com.microsoft.playwright.Playwright
import com.microsoft.playwright.assertions.PlaywrightAssertions.assertThat
import com.microsoft.playwright.options.AriaRole
import com.microsoft.playwright.options.RequestOptions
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
                page.navigate("$base/")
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
        val secret = System.getenv("VERCEL_AUTOMATION_BYPASS_SECRET") ?: return
        require(base.matches(Regex("""https://abyss-[a-z0-9]{9}-46ki75s-projects\.vercel\.app"""))) {
            "Refusing to send the bypass secret outside an Abyss deployment"
        }
        // Use the shared cookie jar so redirects and subresources never receive the bypass header.
        val options = RequestOptions.create()
            .setHeader("x-vercel-protection-bypass", secret)
            .setHeader("x-vercel-set-bypass-cookie", "true")
            .setMaxRedirects(0)
        page.request().get("$base/", options).dispose()
    }
}
