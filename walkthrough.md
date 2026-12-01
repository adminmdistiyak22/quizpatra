# Security Summary

**Reviewed Files**: 14 (`server.ts`, `server/vectorPdfGenerator.ts`, `server/firebaseServerAuth.ts`, `firestore.rules`, `src/firebase.ts`, `src/App.tsx`, `src/components/AdminAuthGate.tsx`, `src/components/AdminDashboard.tsx`, `src/components/BoardVviStudio.tsx`, `src/components/DynamicPageView.tsx`, `src/components/HelpSupportView.tsx`, `src/components/PlansView.tsx`, `src/utils/photoScanClient.ts`, `src/utils/vectorPdfClient.ts`)
**Issues Resolved**: 6

### Issues Resolved
| Area | File | Line | What Was Happening | Impact | Status | How It Was Fixed |
|---|---|---|---|---|---|---|
| Unauthenticated Paid AI Generation & Credit Bypass | `server.ts` | 1320–1601 | `/api/generate-vvi-questions` did not verify the caller's Firebase login token or deduct VVI credits server-side, allowing direct API requests without paying or spending credits. | High | Fixed | Added RS256 Firebase ID token verification, server-side Firestore `vviCredits >= 1` checks, per-user concurrency lock, and atomic server-side credit deduction + history commit before returning generated VVI papers. |
| Client-Trusted Pro Status & Free Page Limit Bypass | `server.ts` | 1913–2008 | `/api/export-pdf` trusted client-supplied `isProActive`, `appConfig.watermarkText`, and `maxAllowedPages`, allowing Free users to bypass watermarks and the 3-page/day limit. | High | Fixed | Server now derives Pro/VVI status directly from Firestore using the verified user's token, applies authoritative watermark settings from `appConfig/public`, and enforces the 3-page/day cap server-side. |
| Server-Side Request Forgery (SSRF) in PDF Export | `server/vectorPdfGenerator.ts` | 656–765 | `resolveImageBuffer` fetched arbitrary `http://` and `https://` URLs supplied in `/api/export-pdf` without blocking private, loopback, or cloud metadata addresses or bounding response size. | High | Fixed | Restricted remote image fetches to `https:` public hosts, resolved DNS to block loopback/private/link-local/metadata IP ranges, disabled redirects, and enforced a 6 MB response limit. |
| Unauthenticated Cache Refresh & Cross-Origin API Calls | `server.ts` | 1853–1889 | `/api/share-preview-refresh` accepted unauthenticated POSTs, and `/api/*` mutation routes lacked same-origin checks and defensive response headers. | Medium | Fixed | Restricted `/api/share-preview-refresh` to verified Admin tokens, added same-origin verification on `/api/*` write requests, and added `X-Content-Type-Options: nosniff` and `Referrer-Policy` headers. |
| Unauthenticated AI Quota Drain | `server.ts` | 437–481 | `/api/extract-from-images` did not check Firestore's `aiPhotoScanEnabled` / `aiPhotoProOnly` flags or per-user daily limits on the backend. | Medium | Fixed | Enforced server-side `aiPhotoScanEnabled`, `aiPhotoProOnly` (verified Firestore Pro check), tightened burst rate limits (30 req / 10 min), and added daily free AI call caps. |
| Unsafe External Link Schemes | `src/components/DynamicPageView.tsx` & `src/components/HelpSupportView.tsx` | 10–39 / 16–65 | Dynamic page links and social URLs were passed directly to `<a href>` without validating that the scheme is `http:` or `https:`. | Medium | Fixed | Added URL scheme validation (`http:` / `https:` only) before rendering external anchor links. |

### Safeguards Verified
| Area | File | How It's Protected |
|---|---|---|
| Gemini API Key | `.env.example`, `server.ts` | `GEMINI_API_KEY` is read strictly on the Node.js server (`process.env.GEMINI_API_KEY`) and is never bundled into frontend code or returned to browsers. |
| Database Access & Billing Rules | `firestore.rules` | Strictly enforces `isOwner`, `isVerifiedUser`, explicit field allowlists, immutable `planId`/`planExpiryMs` for non-admins, `pending`-only payment creation, atomic `vviCredits` decrement with `getAfter(...)`, and admin-only `/users` listing and `/adminSecrets` access. |
| Admin Authentication | `src/components/AdminAuthGate.tsx`, `src/firebase.ts` | Requires verified Google Sign-In matching `adminmdistiyak22@gmail.com` plus salted PBKDF2-SHA256 verification against `/adminSecrets/credentials` (readable only by verified admin in Firestore rules). |
| Dependency Audit | `package.json`, `bun.lock` | `bun audit` flagged only 3 transitive advisories in `eslint` (`cross-spawn` Windows batch file issue, dev-only) and `@firebase/firestore-compat` (`@grpc/grpc-js`, unused in browser WebChannel/REST flows); latest `firebase` (`13.4.0`) and `eslint` (`10.15.0`) are already installed. |

## PoC Verification

### Unauthenticated VVI Generation & Credit Replay Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Missing Server-Side Auth & Credit Verification |
| Impact | High |
| Affected File | `server.ts:1320-1601` |
| Test Scenario | Sending `POST /api/generate-vvi-questions` without an `Authorization` header (or firing concurrent requests with 1 credit) to generate ₹29/₹99 Board VVI papers for free. |

#### How It Was Fixed
Added Firebase RS256 ID token verification (`verifyFirebaseIdToken`), an in-memory per-user flight lock (`vviInFlightUids`), Firestore `vviCredits >= 1` validation, and atomic server-side Firestore `:commit` credit deduction + history creation prior to returning the paper.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Unauthenticated `POST /api/generate-vvi-questions` arrives at `handleGenerateVviQuestions` (`server.ts:1315`). | Input enters handler |
| 2 | Server fetches `vviProRequired` (`server.ts:1320`) and calls `verifyFirebaseIdToken(req.headers.authorization)` (`server.ts:1328`). | Returns `null` when token is missing/forged |
| 3 | Guard at `server.ts:1335-1340` rejects with HTTP `401` before calling Gemini; if authenticated with `vviCredits < 1`, `server.ts:1355-1361` rejects with HTTP `403`; concurrent requests hit `vviInFlightUids.has(authUser.uid)` (`server.ts:1341`) with `429`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Paid Board VVI generation can no longer be invoked without a verified Google session and at least 1 valid Firestore credit, and credits are atomically deducted server-side.

### Client-Forged Pro Watermark & 3-Page PDF Limit Bypass
#### Summary
| Field | Value |
|---|---|
| Issue Type | Client-Trusted Entitlement Flags |
| Impact | High |
| Affected File | `server.ts:1913-2008` |
| Test Scenario | Calling `POST /api/export-pdf` with `{ isProActive: true, appConfig: { watermarkText: "" } }` and no `maxAllowedPages` to strip watermarks and export >3 free pages per day. |

#### How It Was Fixed
`/api/export-pdf` ignores client-supplied `isProActive` and `appConfig`, verifies the Firebase ID token, reads the user's real plan/expiry from Firestore, loads watermark settings from `appConfig/public`, and enforces the 3-page daily limit server-side.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | Forged payload `{ isProActive: true }` enters `app.post('/api/export-pdf')` (`server.ts:1913`). | Input enters handler |
| 2 | Server verifies token (`server.ts:1929`) and computes `serverIsProActive` from Firestore (`server.ts:1940`), evaluating to `false` for Free/guest callers. | Client flag ignored |
| 3 | Server enforces `effectiveAppConfig` watermark (`server.ts:1961-1966`) and rejects exports exceeding `Math.min(serverRemaining, clientMax)` with HTTP `403 FREE_PDF_PAGE_LIMIT` (`server.ts:1975-1998`). | **Handled Safely** |

#### Conclusion
**Fix Verified** - Free users cannot bypass watermarks or the 3-page daily PDF export limit by modifying request payloads or clearing browser storage.

### Server-Side Request Forgery (SSRF) in Vector PDF Image Loader
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unvalidated Server-Side URL Fetch |
| Impact | High |
| Affected File | `server/vectorPdfGenerator.ts:656-765` |
| Test Scenario | Submitting `POST /api/export-pdf` with `doc.logoUrl = "http://169.254.169.254/latest/meta-data/"` or `"http://127.0.0.1:3000/api/health"`. |

#### How It Was Fixed
Restricted `resolveImageBuffer` to `data:image/(jpeg|jpg|png);base64,...` or `https:` public URLs whose DNS-resolved IPs are all outside loopback, private, link-local, carrier-grade NAT, and multicast ranges, with `redirect: 'error'` and a 6 MB streaming byte limit.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `doc.logoUrl` enters `resolveImageBuffer` (`server/vectorPdfGenerator.ts:727`). | Input enters helper |
| 2 | `parseDataUrlImage` returns `null`; `isSafePublicImageUrl` (`server/vectorPdfGenerator.ts:693-725`) rejects non-`https:` schemes (`http://169.254.169.254/...`) and `isBlockedIpAddress` (`server/vectorPdfGenerator.ts:656-691`) rejects private/link-local/loopback IPs. | Blocked before network socket opens |
| 3 | `resolveImageBuffer` returns `null` without executing `fetch()`. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Internal network hosts, localhost ports, and cloud metadata endpoints cannot be probed via `/api/export-pdf`.

### Unsafe External URL Schemes in Dynamic Pages & Social Links
#### Summary
| Field | Value |
|---|---|
| Issue Type | Unsafe Link Scheme Rendering |
| Impact | Medium |
| Affected File | `src/components/DynamicPageView.tsx:10-44` |
| Test Scenario | A dynamic page record containing `externalUrl: "javascript:alert(1)"`. |

#### How It Was Fixed
Added `toSafeExternalUrl` (`src/components/DynamicPageView.tsx:10-20`) and `toSafeHttpUrl` (`src/components/HelpSupportView.tsx:16-26`) allowing only `http:` and `https:` URLs before rendering anchor elements.

#### Step-by-Step Trace
| Step | What Happens in the Code | Outcome |
|---|---|---|
| 1 | `page.externalUrl = "javascript:alert(1)"` is passed to `toSafeExternalUrl` (`src/components/DynamicPageView.tsx:23`). | Input enters sanitizer |
| 2 | `new URL(...)` parses protocol as `javascript:`, failing `parsed.protocol === 'https:' || parsed.protocol === 'http:'` (`src/components/DynamicPageView.tsx:16`). | Returns `null` |
| 3 | Anchor button at `src/components/DynamicPageView.tsx:41` is not rendered. | **Handled Safely** |

#### Conclusion
**Fix Verified** - Non-HTTP(S) executable link schemes cannot be rendered as clickable anchors.
