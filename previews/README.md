# Automations and Repository 0.1.0 previews

These two self-contained `.jxp` files carry the panel payloads exercised by the Electron installation and migration tests. They target JanusX 0.9.14 through 0.x on macOS arm64, macOS x64, and Windows x64. The candidate signer is dedicated to this build. Its public key is in `preview-keys.json`. The standard desktop and public marketplace require the official release signature.

Automations opens from the toolbox. Repository follows the active workspace in the right sidebar. The desktop compatibility change and the release workflow are on `feat/optional-automation-repository`. Once merged, the workflow signs the packages and publishes them in the JanusX-Plugins release channel.

Verify the downloads from this directory with `shasum -a 256 -c SHA256SUMS`.
