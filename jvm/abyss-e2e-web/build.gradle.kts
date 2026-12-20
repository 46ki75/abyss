plugins {
    kotlin("jvm") version "2.5.0"
}

repositories {
    mavenCentral()
}

dependencyLocking {
    lockAllConfigurations()
    lockMode = LockMode.STRICT
}

dependencies {
    testImplementation("com.microsoft.playwright:playwright:1.66.0")
    testImplementation("com.google.code.gson:gson:2.15.0")
    testImplementation(platform("org.junit:junit-bom:6.1.3"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")
}

// testClasses omits runtime-only JUnit artifacts needed by installChromium.
tasks.register("resolveTestRuntimeClasspath") {
    val runtime = configurations.testRuntimeClasspath.get().incoming.files
    doLast { logger.lifecycle("Resolved ${runtime.files.size} test runtime files") }
}

tasks.register<JavaExec>("installChromium") {
    classpath = configurations.testRuntimeClasspath.get()
    mainClass.set("com.microsoft.playwright.CLI")
    args("install", "--only-shell")
    if (providers.environmentVariable("GITHUB_ACTIONS").isPresent) {
        args("--with-deps")
    }
    args("chromium")
}

tasks.test {
    useJUnitPlatform()
    environment("PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD", "1")
    doNotTrackState("The deployment can change without any test source changes.")
}
