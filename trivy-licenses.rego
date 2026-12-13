package trivy

import rego.v1

exceptions := {
    # Unmodified Stylelint dependency, not distributed in the browser bundle.
    "argparse": "PSF-2.0",
    # Use the BSD-3-Clause option, not AFL-2.1.
    "json-schema": "(AFL-2.1 OR BSD-3-Clause)",
    # Vite's CSS minifier and its native bindings are build tools, not shipped assets.
    "lightningcss": "MPL-2.0",
    "lightningcss-darwin-arm64": "MPL-2.0",
    "lightningcss-linux-arm64-gnu": "MPL-2.0",
    "lightningcss-linux-x64-gnu": "MPL-2.0",
}

ignore if {
    input.FilePath == "pnpm-lock.yaml"
    exceptions[input.PkgName] == input.Name
}
