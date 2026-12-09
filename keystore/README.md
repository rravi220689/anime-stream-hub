# AniStream Release Signing

Release keystores are intentionally kept out of source control. Obtain the existing production keystore through the project's secure credential storage; do not generate a replacement unless you have planned an app-signing key migration.

Set the following environment variables (or equivalent Gradle project properties) before building a signed release:

* `ANISTREAM_STORE_FILE` — absolute path to the keystore
* `ANISTREAM_STORE_PASSWORD`
* `ANISTREAM_KEY_ALIAS`
* `ANISTREAM_KEY_PASSWORD`

Without all four values, Gradle builds an unsigned release APK. Store secrets in a password manager or CI secret store, never in this repository.
