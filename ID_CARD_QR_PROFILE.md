# Employee ID Card, QR Code & Digital Profile

Setup, deployment and operating guide, plus the test report for the release that made the ID card match the approved artwork (55 × 85 mm) and connected its QR code to the digital employee profile.

---

## 1. What changed

| Area | Behaviour |
|---|---|
| **Card artwork** | Front and back are drawn as vectors from measurements of the approved artwork `BSC_ID card_Artwork`: 55 × 85 mm, portrait, 3.18 mm corners. The colours are red `#EE3223`, wave `#F1623E`, navy `#192E7C`, logo tile `#FEF228` and ink `#231F20`. The approved logo file (`frontend/public/brand/bsc-logo-600.png`) is used as-is. |
| **Front** | Logo, photograph, name, designation and `EMPLOYEE ID: …`. All values are read from the employee record. |
| **Back** | Blood group, emergency contact, authorised signatory, return address and phone, website. The QR code is on the right, with "SCAN TO VERIFY" and the employee ID below it. |
| **QR code** | Encodes only `APP_URL/employee/profile/<token>`. The token is 32 random characters, cannot be guessed and holds no personal data. Reprinting reuses the same token. Administrators can regenerate it (the old token stops working), revoke it with a reason, or reactivate it. |
| **Digital profile** | `/employee/profile/<token>` is public and not indexed by search engines. Administrators choose which fields appear. Salary, bank, identity documents, date of birth, personal phone and address are never selected from the database for this page. Inactive employees show "Not an active employee"; revoked or unknown tokens show "Invalid QR Code". |
| **Old QR links** | Cards printed with `/employee/verify/<token>` redirect permanently (308) to the new profile, so existing cards keep working. |
| **ID Card Management** (`/dashboard/qr-cards`) | Search; filter by location, employee status and QR status. Preview front and back. Issue, regenerate, revoke or reactivate a QR code. Single and bulk PDF, ZIP, print, and CSV/Excel export of card records. Clicking or pressing Enter on a row opens the employee. |
| **Employee record** | The *ID card* tab shows a live preview (finished or print view), QR status, the profile link, and PDF/PNG/print downloads. |
| **ID Card & Profile Settings** (`/dashboard/settings/id-card`) | Card back-side text, profile field visibility, social media accounts, and store address/PIN/phone/map link. |

## 2. Print output

| Download | Use |
|---|---|
| **Press-ready PDF** (`layout=press`) | One page per side. The 55 × 85 mm TrimBox has 3 mm bleed (61 × 91 mm BleedBox), crop marks and a slug. The pink die-cut line sits on a separate PDF layer named **"Die line (do not print)"**, which is marked *non-printing*. Give this file to the card printer. |
| **Actual-size PDF** (`layout=card`) | Each page is exactly 55 × 85 mm with no guides, for card printers that print one card per page. |
| **A4 sheet PDF** (`layout=sheet`) | Nine actual-size cards per A4 page, plus a backs page mirrored for duplex printing. Print at **100 % / Actual size**, never "Fit to page". |
| **PNG** | Each side at 300 DPI (720 × 1075 px including bleed), without the die line. |
| **ZIP** | One press-ready PDF per selected employee. |

All PDFs are vector except the photograph. Text is set in Helvetica / Times Bold, which are built into every PDF reader and RIP.

## 3. Deployment

1. **Set the base URL** in the server environment (`.env` or the hosting panel):
   ```
   APP_URL="https://<the dashboard domain>"
   ```
   This is the only place the domain is configured. The QR codes, profile links and exports all read it. In production the card and bulk downloads refuse to run when `APP_URL` is missing or points at `localhost`, so a card can never be printed with a QR code that does not work.
   > ⚠️ The current `.env` has `https://empidcard.bsctextiles.in` (**bsc**), but the specification says `https://empidcard.bsqtextiles.in` (**bsq**). Confirm the correct domain **before printing any cards**: a QR code cannot be changed after printing.
2. **Build and start** as usual: `npm run build`, then `npm start`. The database migration `021_id_card_digital_profile.sql` runs automatically at start-up. It is additive only: it adds `locations.pincode/mapUrl/latitude/longitude` and three revocation columns on `employee_qr_tokens`, and creates `company_social_links`. It fills empty PIN codes from the existing store addresses where a 6-digit PIN is present. No existing data is changed or removed. `npm run db:migrate` runs it by hand.
3. **Back up the database first** (`npm run db:backup`), as with every release.

## 4. One-time administration after deployment

In **Administration → ID Card & Profile Settings**:

1. **Card & profile.** Check the company name, website and return address/phone printed on the back. Choose whether the back shows the head-office address or the employee's own store. Choose which fields the public profile shows.
2. **Social media & official accounts.** Add the official Instagram, Facebook, YouTube and other accounts. Links must be `https://` and on the platform's own domain; a Facebook entry with a non-Facebook link is rejected. Only accounts marked *Shown* appear on profiles.
3. **Store addresses & directions.** For each store (BEL, DAV, SHI, HUB), paste the Google Maps share link and check the PIN and phone. Without a map link, *Get Directions* searches the address. Use **Test Get Directions** to check each one.
4. **Company phone.** System Settings currently holds the placeholder `+91 00000 00000`. It is hidden on profiles until a real number is entered in **System Settings**.

## 5. Permissions

| Action | Permission (checked on the server) |
|---|---|
| View ID card management, previews and QR status | `qr.view` + QR section access |
| Download, print and bulk-generate cards | `qr.print` (granted with `qr.view`) |
| Issue, regenerate, revoke, reactivate a QR code; see the full profile link | `qr.manage` |
| Export card records (CSV/Excel) | `exports.view` |
| Card text, profile fields, social accounts | `settings.manage` |
| Store address, PIN, phone, map link | `masters.manage` |

Users only ever see employees within their own location/section scope, in lists, previews, bulk runs and exports.

**Audited actions:**
- QR codes: generate, regenerate, revoke (with reason), reactivate.
- Cards: preview, download and bulk generation.
- Settings: ID card settings changes (including which profile fields were shown or hidden), social account create/update/delete, and store setting changes.

## 6. Test report (12 Dec 2026)

Checks were run on the development machine. Integration and end-to-end tests ran against the **`bsc_hrms_shadow`** database, with both the production server and the tests pointed at it. The live `bsc_hrms` database was not used, and a check confirmed nothing was written to it.

| Check | Result |
|---|---|
| Type check, backend + frontend (`npm run typecheck`) | **Pass**, 0 errors |
| Lint (`npm run lint`) | **Pass**, 0 errors. 1 warning, older than this work (`audit-dashboard.tsx`: `FILTER_KEYS` only used as a type). |
| Unit tests (24 files) | **Pass**, 209 / 209. Includes 21 ID card tests: artwork geometry, safe margins, PDF boxes and non-printing die layer, QR decoded from a 300 DPI render, profile privacy, URL validation. |
| Production build (`npm run build`) | **Pass** |
| End-to-end scenario on the production build | **Pass**, 74 / 74 (details below) |
| Integration suites (api, rbac, enhancement, audit-trail, loan-recovery) | 81 / 87 pass. The 6 failures are outside this feature (below). |

**End-to-end scenario covered:**
- Migration applied and existing data kept.
- Management, settings and employee pages render.
- QR issue and regenerate (the old token stops working), PNG.
- Front and back SVG with data from the database.
- Press, actual-size and A4 PDFs, with page sizes and the die layer checked.
- Public profile without login: name shown, no private values, `noindex`.
- Old `/employee/verify` link redirect; unknown token shows "Invalid QR Code".
- Hiding a field removes it and blocks the photo endpoint; unsafe website and map links are rejected.
- Social accounts: wrong-domain link rejected, approved link shown, hidden link not shown.
- Store map link used for Get Directions.
- Revoke (profile invalid, second revoke refused), then reactivate (the same printed card works again).
- Bulk PDF and ZIP; CSV/Excel export.
- Eight anonymous requests refused.
- Audit entries for every administrative action.

**Integration failures not caused by this work:**
- `api › invalidates the session after logout`: the `hr@bsctextiles.com` test account in the shadow database has a different password from the one in the test (login returns 401). Resetting that test account's password fixes it.
- `loan-recovery` (5 tests): the loan import inserts a value into the generated column `loan_recovery_records.importKey` and MySQL rejects it. The loan module was not changed in this release; it needs its own fix.

**Problems found and fixed along the way:**
- Every ZIP download (bulk ID cards and the master export ZIP) failed with a server error. The installed `archiver` 8 no longer has a default export, and the master export also loaded `stream` in a way the production bundle breaks. A shared helper (`backend/lib/exports/zip-archive.ts`) now handles both.
- The old public verify page showed document status and hard-coded addresses. It has been replaced by the field-controlled profile.
- Cards and the public profile now fall back to the employee's previous photo when the current photo file is missing, as the staff photo view already did. The profile shows a neutral silhouette instead of a broken image.
- The employee list loaded every full-size photo again on each visit, and the server and browser rendered different photo URLs. It now loads small cached thumbnails.
- Bulk generation "by filter" could widen a user's scope; scope and filters are now combined.

## 7. Open points to confirm

1. **Domain:** `bsctextiles.in` (in `.env`) or `bsqtextiles.in` (in the specification)? See §3.
2. **Logo lockup:** the approved logo file in the repository includes "SINCE 1938" with rules. The artwork shows a slightly smaller lockup. The repository file was used unchanged, as instructed. If the artwork version is the approved one, replace the transparent logo files in `frontend/public/brand/` (`bsc-logo.png`, `bsc-logo-600.png`, `bsc-logo-600.webp`, same names and proportions; the cards use `bsc-logo-600.png`). Rebuild, and every card picks it up.
3. **Print proof:** print one A4 sheet at 100 % and measure a card (55 × 85 mm) before a full print run, and ask the card printer to confirm the die layer is switched off on their RIP.
