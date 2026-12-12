import com.google.gson.JsonParser
import com.microsoft.playwright.Page
import com.microsoft.playwright.Playwright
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
}
