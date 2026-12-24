# Google Play readiness

**Verdict:** the code-level blockers found in the audit are fixed. Submission still needs the items under "Before you submit", and the native build has not been compiled (no Android SDK was available).

## Relationship to Hevy
- **Code and assets:** no Hevy code, logos, icons or copy are used. The visual identity (ember accent, anvil mark, Figtree type, wordmark in Chakra Petch) is original; the layout follows common gym-logger conventions (set table, rest timer, history list) which are not protectable.
- **Names:** app copy, API descriptions and README no longer describe the product as a clone. The only remaining "Hevy" strings are the CSV and API **import** features, with a non-affiliation note. Nominative use for compatibility is generally fine; keep it out of the store title, short description, icon and keywords.
- **Exercise media:** exercise illustrations are the RepDB free tier ("Exercise data by RepDB (repdb.co)", licence v1.0: in-app use with a visible credit, no republishing of the dataset, no generative-AI derivation, never the premium-samples folder). Because this repository is public the images are **not committed**: `apps/web/scripts/fetch-exercise-art.mjs` downloads the 512px flat stills from RepDB's repository at the pinned commit in `src/lib/exercise-art-map.json` during `pnpm --filter @anvil/web build` and they end up only inside the built app. The credit is in Settings > Privacy & Legal and under each demo. Set `ANVIL_REQUIRE_EXERCISE_ART=1` to make the build fail if the download fails. The old hot-linked datasets are switched off via `FEATURES.thirdPartyExerciseMedia`; their URLs still sit in `exercise-media.ts` and the seed data and can be deleted.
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
4. Exercise media: done, CC BY-SA 4.0 illustrations bundled with credit (see above).
5. Listing assets are in `docs/store-assets/` (512 icon, 1024x500 feature graphic).

## Not verified
Gradle flavors, the manifest overlay, Kotlin and XML colour changes, the Wear module, the workflows and targetSdk 36 behaviour were never compiled or run. Web and API typecheck, builds and tests pass.


---

## Re-audit (v0.28.x)

**Verdict:** not submittable yet. No code-level hard blocker remains in the Play flavor, but several Console tasks and four small hardening changes are open. Nothing below was compiled or run on a device.

### Fix before upload (code, small)
| # | Finding | Why it matters | Fix |
|---|---|---|---|
| 1 | `android:allowBackup="true"` with no `dataExtractionRules` | Android auto-backup can copy the WebView storage (JWT, settings) to Google Drive / device transfer | Set `allowBackup="false"` (or add data-extraction rules excluding `webview`) in the Play flavor |
| 2 | `usesCleartextTraffic="true"` and `allowMixedContent: true` | Needed for LAN self-hosting, but Play security review and pre-launch report flag it; reviewers will connect over HTTPS | In the Play flavor use an NSC that permits cleartext only for `localhost`/private names, or require HTTPS and keep cleartext in self-host only |
| 3 | `libadb-android`, BouncyCastle, Conscrypt linked into the Play flavor | Dead code for Play (sideloading is hidden) but still ships native libs, adds size, and an ADB client in a Play binary invites a manual review | Move the dependencies to `selfhostImplementation` and stub the classes in `src/play` |
| 4 | `minifyEnabled false` | Larger AAB, no R8 shrinking | Enable R8 + resource shrinking for `playRelease` after adding Capacitor keep rules |
| 5 | `POST_PROMOTED_NOTIFICATIONS` + `android.requestPromotedOngoing` | Android 16 only; harmless, but justify or drop | Keep if the live workout notification uses it |
| 6 | Wear module `targetSdk 35` | Wear OS apps must meet the same target requirement | Raise to 36 when the Wear APK is published |
| 7 | 16 KB page size | Apps targeting 35+ with native libs must be 16 KB aligned (Conscrypt, libadb) | Build with AGP 8.9.1 (ok), then check the AAB with `bundletool`/`zipalign -P 16`; after item 3 only Capacitor remains |

### Console tasks (cannot be done in code)
1. **App access:** the app needs a server. Give reviewers a reachable HTTPS demo server and a test login, or the app will be rejected as non-functional. Decide whether the Play build ships with a default hosted backend.
2. **Privacy policy URL** (public page) and **account-deletion web URL**; the in-app deletion exists.
3. **Data safety form:** account info, health & fitness, photos (AI meal logging), user-generated content, identifiers. State encryption in transit (true only for HTTPS servers) and the deletion path.
4. **Health apps declaration** and the **Health Connect permission declaration**: 17 permissions are requested. Remove what you cannot justify (`READ_HEALTH_DATA_HISTORY`, `READ_TOTAL_CALORIES_BURNED` and `WRITE_NUTRITION` are the likeliest to be questioned) and provide the demo video for the rest.
5. **UGC policy:** report/block exist; add in-app Terms acceptance at sign-up (there is none today) and commit to reviewing reports.
6. **AI-generated content:** the AI meal parser sends photos/text to a configured provider. Disclose it, and add an in-app way to flag bad output.
7. **Store listing:** short/long description, Health & Fitness category, contact email, at least 2 phone screenshots (7"/10" tablet screenshots optional), content rating questionnaire, target audience 18+ (not for children).
8. **Play App Signing** enrolment; keep the upload keystore backed up. First upload needs an internal-test track run; new personal accounts need a 12-tester, 14-day closed test before production.
9. **Trademark:** search "Anvil" in Health & Fitness before launch; do not use Hevy's name anywhere in listing text.
10. **Open-data attribution:** BLS (CC BY 4.0), Open Food Facts (ODbL) and USDA credits are in Settings; mirror them in the listing description.

### Done in this pass
- Regenerated `docs/store-assets/` (512 icon and 1024x500 feature graphic) for the new black/white anvil mark. The previous files still showed the old violet icon.
- Play flavor now sets `allowBackup="false"` (item 1 above). Items 2-7 are still open.
