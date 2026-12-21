# Google Play readiness

**Verdict:** the code-level blockers found in the audit are fixed. Submission still needs the items under "Before you submit", and the native build has not been compiled (no Android SDK was available).

## Relationship to Hevy
- **Code and assets:** no Hevy code, logos, icons or copy are used. The visual identity (ember accent, anvil mark, Figtree type, wordmark in Chakra Petch) is original; the layout follows common gym-logger conventions (set table, rest timer, history list) which are not protectable.
- **Names:** app copy, API descriptions and README no longer describe the product as a clone. The only remaining "Hevy" strings are the CSV and API **import** features, with a non-affiliation note. Nominative use for compatibility is generally fine; keep it out of the store title, short description, icon and keywords.
- **Exercise media:** GIFs are hot-linked from community GitHub datasets whose licences were not verified. The naming matches ExerciseDB conventions. They are **excluded from the Play flavor** (`VITE_BUILD_CHANNEL=play`). Replace them with licensed or self-made media before enabling.
- This is an engineering review, not legal advice. Run a trademark search on "Anvil" and the package `com.anvil.app` before launch.

## Play policy checklist
| Area | Status |
|---|---|
| Self-updating APK / install packages | Removed from Play UI; `REQUEST_INSTALL_PACKAGES` stripped by `src/play/AndroidManifest.xml`. Updater and ADB classes still compile in (dead code). |
| Account deletion (in app) | Done: Settings, Privacy & Legal; `DELETE /api/v1/auth/me`. Also needs a **web URL** for deletion in the Console. |
| Privacy policy | Template in `docs/PRIVACY_POLICY_TEMPLATE.md`; you must host it and set `VITE_PRIVACY_POLICY_URL`. |
| User-generated content | Report (post, comment, profile) and block added, with a blocked list and an admin `GET /social/reports`. You must actually review reports. |
| Data safety form | Declare: account info, health and fitness, photos (AI meal logging, sent to the configured provider), user content. Data is encrypted in transit only if the server uses HTTPS. |
| Health Connect | 15 permissions requested; each needs a Console declaration and a justification video. Drop any you do not need. |
| Target API | `targetSdk 36` on the Play flavor only. Test on an Android 16 device. |
| Medical claims | In-app disclaimer added; keep store text free of medical claims. |
| Cleartext traffic | Enabled to allow LAN servers. Review for Play, or restrict with a network security config. |
| Reviewer access | Reviewers need a reachable demo server and credentials in App access. |

## Before you submit
1. Build with `.github/workflows/play-aab.yml` (manual) and install the bundle on a real device.
2. Host the privacy policy and an account-deletion page; fill in the Data safety and Health Connect forms.
3. Provide a demo server and test login.
4. Replace or license exercise media if you want it in the Play build.
5. Listing assets are in `docs/store-assets/` (512 icon, 1024x500 feature graphic).

## Not verified
Gradle flavors, the manifest overlay, Kotlin and XML colour changes, the Wear module, the workflows and targetSdk 36 behaviour were never compiled or run. Web and API typecheck, builds and tests pass.
