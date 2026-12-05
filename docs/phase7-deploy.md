# Phase 7 Security Hardening — Deployment Runbook & Rollout Order

> **CRITICAL:** Do NOT deploy `firestore.rules` or `storage.rules` before deploying Cloud Functions and running the backfill scripts below. Doing so out of order will break subscription approvals, credit publishing, username logins, and payment-instruction visibility on installed clients.

---

## 1. Compatibility Matrix (Installed Old Web & Android Clients)

| Phase 7 Item | Impact on Old Installed Clients | Safe Handling / Required Rollout |
| --- | --- | --- |
| **1. Subscription & Credit Server Authority** | **BREAKING for old clients** when publishing/renewing paid `offer` listings using `listing_credits` or activating a subscription client-side (old clients attempt client writes to `subscription_status`, `listing_credits`, `subscription_plan`, which new `firestore.rules` reject with `PERMISSION_DENIED`). | Deploy `onSubscriptionStatusApproved` and `publishOrRenewOfferWithCredit` Cloud Functions **BEFORE** deploying `firestore.rules`. Release updated web & Android clients before enforcing strict `firestore.rules`, OR accept that un-updated old clients cannot spend listing credits until updated. Admin subscription approvals continue to work immediately because `onSubscriptionStatusApproved` syncs `users/{uid}` server-side. |
| **2. `usernames/{username}` Email Removal** | **BREAKING for old clients** signing in via username once `email` is stripped and unauthenticated `usernames` reads are blocked (old clients read `usernames/{u}.email` unauthenticated before `signInWithEmailAndPassword`). | Deploy `resolveUsernameToEmail` & `checkUsernameAvailability` Cloud Functions first, release updated clients that call `resolveUsernameToEmail`, then deploy `firestore.rules` and run `scripts/strip-username-emails.ts --apply`. |
| **3. Firebase App Check (Monitor Mode)** | **Non-breaking** while in **MONITOR** mode (unverified/old clients still succeed while telemetry is collected). | Roll out updated clients with reCAPTCHA Enterprise (web) and Play Integrity (Android) first. Watch Monitor telemetry before enabling Enforcement (Section 4). |
| **4. Relationship-Gated Notifications & Rate Limits** | **Partially breaking for old clients** only on bulk group/meeting notifications, teacher-invite alerts, listing-expiry alerts, and client-side `new_comment` / `subscription_update` notification writes. Comment, review, and rating notifications now fire automatically from Firestore triggers (`onListingCommentCreated`, `onReviewCreated`, `onMarketplaceRatingWritten`, `onSubscriptionStatusApproved`). | Deploy notification Cloud Functions (`sendAdminTargetedNotifications`, `sendBulkRelationshipNotifications`, and Firestore triggers) **BEFORE** deploying `firestore.rules` so triggers cover comment/review/rating/subscription alerts even from old clients. |
| **5. `users/{uid}/payment/info` Isolation & Storage Verification** | **Safe for verified old clients** once backfill + Cloud Function triggers are live: `syncPaymentAccessOnChatCreated` & `syncPaymentAccessOnEnrollmentCreated` auto-provision `users/{provider_id}/payment_access/{student_id}` whenever an old client opens a chat or submits an enrollment. Unverified Storage reads (`avatars/`, `profile_attachments/`) are blocked (`isSignedIn()` requires `email_verified == true`). | Deploy `syncPaymentAccessOnChatCreated` & `syncPaymentAccessOnEnrollmentCreated` and run `scripts/backfill-payment-access.ts --apply` **BEFORE** deploying `firestore.rules`. |
| **6. Fail-Closed OTA Signature Verification** | **Non-breaking for signed manifests**; release web/Android builds now fail closed if `VITE_DELTA_PUBLIC_KEY` is missing. | Set `VITE_DELTA_PUBLIC_KEY` (repo variable) and `DELTA_SIGNING_PRIVATE_KEY` (repo secret) in CI before building web/APK releases. |
| **7. Android Hardening (`allowBackup=false`, R8, Release Signing)** | **Safe** for future APK installs/upgrades (same release keystore signature required to upgrade existing release APKs). | Configure `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` secrets in GitHub Actions before dispatching `build_type=release`. |
| **8. Custom Claims Admin Auth (`admin` / `role=super_admin`)** | **Non-breaking during Release 1** because `isTransitionalBootstrapOwnerEmail()` and `/admins/{uid}` fallback remain active until Release 2 cleanup. | Run `scripts/set-admin-claim.ts --email <admin> --apply` and have admin sign out & back in (to refresh ID token) before removing transitional email checks in Release 2. |

---

## 2. Target Environment Identifiers

- **Firebase Project ID:** `sila-38c44`
- **Firestore Database ID:** `ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d`
- **Cloud Storage Bucket:** `sila-38c44.firebasestorage.app`

---

## 3. Exact Rollout Sequence & Commands

### Step 1 — Set Environment & Build Cloud Functions

```bash
export GCLOUD_PROJECT="sila-38c44"
export FIRESTORE_DATABASE_ID="ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d"
# Ensure GOOGLE_APPLICATION_CREDENTIALS points to a privileged service account JSON (NEVER commit to git)

npm --prefix functions ci
npm --prefix functions run build
npm --prefix functions run test
```

### Step 2 — Deploy Cloud Functions FIRST (Before Strict Rules)

Deploys subscription/credit functions, username lookup/availability callables, notification callables + triggers, and `payment_access` sync triggers:

```bash
npx firebase use sila-38c44
npx firebase deploy --project sila-38c44 --only functions
```

### Step 3 — Deploy Composite Firestore Indexes

```bash
npx firebase deploy --project sila-38c44 --only firestore:indexes
```

Wait until all indexes show `Ready` in Firebase Console -> Firestore -> Indexes (or `gcloud firestore indexes composite list`).

### Step 4 — Run One-Time Backfill & Admin Claim Scripts (Dry-Run First)

1. **Assign Super Admin custom claims (`{ admin: true, role: 'super_admin' }`) + `admins/{uid}` doc:**
   ```bash
   npx tsx scripts/set-admin-claim.ts --email "moftahm7174@gmail.com" --dry-run
   npx tsx scripts/set-admin-claim.ts --email "moftahm7174@gmail.com" --apply
   ```
   *(The target admin must sign out and sign back in or wait up to 1 hour for the client ID token to refresh with the new claims.)*

2. **Backfill `users/{provider_id}/payment_access/{student_id}` from historical `chats` and `classes_enrollments`:**
   ```bash
   npx tsx scripts/backfill-payment-access.ts --dry-run
   npx tsx scripts/backfill-payment-access.ts --apply
   ```

3. **Strip `email` field from existing `usernames/{username}` documents** *(ONLY after updated clients using `resolveUsernameToEmail` are live — see Step 5/6 if staggering old clients)*:
   ```bash
   npx tsx scripts/strip-username-emails.ts --dry-run
   npx tsx scripts/strip-username-emails.ts --apply
   ```

### Step 5 — Release Updated Web & Android Clients (Before Strict Rules for Zero-Downtime)

1. Configure build environment / GitHub Actions secrets & variables:
   - `VITE_RECAPTCHA_ENTERPRISE_SITE_KEY` (reCAPTCHA Enterprise public site key registered in Firebase App Check for Web)
   - `VITE_DELTA_PUBLIC_KEY` (ECDSA P-256 SPKI PEM public key)
   - `DELTA_SIGNING_PRIVATE_KEY` (matching ECDSA P-256 private key secret)
   - `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`
2. Build & deploy web hosting (with signed delta manifest):
   ```bash
   npm run lint
   npm run build
   # Verify dist/delta-manifest.json has signatureAlg & signature before publishing dist/
   ```
3. Trigger GitHub Actions workflow **`Build Sila Android APK`** with `build_type=release` (requires Play Integrity registered in Firebase App Check for SHA-256 certificate fingerprint of the release keystore).

### Step 6 — Deploy Hardened Firestore & Storage Security Rules

Once Step 2 (Functions), Step 4 (Admin Claims + `payment_access` backfill), and Step 5 (updated clients) are in place:

```bash
# Re-verify rules syntax & emulator suite locally
npx eslint firestore.rules
npx firebase emulators:exec --project sila-38c44 --only firestore,auth "npx tsx --test firestore.rules.test.ts"
npx firebase emulators:exec --project sila-38c44 --only storage "npx tsx --test storage.rules.test.ts"

# Deploy rules
npx firebase deploy --project sila-38c44 --only firestore:rules,storage
```

Run `scripts/strip-username-emails.ts --apply` if deferred until after Step 5.

---

## 4. Firebase App Check: Monitor -> Enforce Rollout Playbook

App Check is initialized in **MONITOR** mode in `src/lib/appCheck.ts` (Web: `ReCaptchaEnterpriseProvider`) and `android/app/src/main/java/com/sila/edu/MainActivity.java` (Android: `PlayIntegrityAppCheckProviderFactory`, with `DebugAppCheckProviderFactory` reflection only on `BuildConfig.DEBUG`).

### Prerequisites in Firebase Console
1. **Web App -> App Check:** Register **reCAPTCHA Enterprise** site key (`VITE_RECAPTCHA_ENTERPRISE_SITE_KEY`), set token TTL (e.g. `1h`), and keep **Enforce** OFF.
2. **Android App -> App Check:** Register **Play Integrity**, add the release keystore SHA-256 fingerprint (and Play Console link if distributed via Play), set token TTL (`1h`), and keep **Enforce** OFF.
3. **Cloud Functions:** Do **not** set `enforceAppCheck: true` on `onCall` functions until all old mobile APKs without App Check are retired.

### Metrics to Watch Before Enforcing (Minimum 7–14 Days)
In **Firebase Console -> App Check** (per service: **Cloud Firestore**, **Cloud Storage**, **Authentication**, **Cloud Functions**):
- **Verified Requests %** (`>= 99%` of active DAU traffic over 7 consecutive days).
- **Outdated App Requests %** (`< 1%` — confirms old APKs/cached PWAs without App Check tokens have upgraded).
- **Unknown Origin / Unverified Token Errors** — verify zero false positives on:
  - Capacitor Android WebView hybrid requests (`https://localhost` / `capacitor://localhost` origin vs native Play Integrity calls).
  - Real user browsers with strict privacy extensions blocking `recaptcha.net`.
  - Cloud Functions (`resolveUsernameToEmail`, `checkUsernameAvailability`, `publishOrRenewOfferWithCredit`, `sendBulkRelationshipNotifications`, `sendAdminTargetedNotifications`).

### Switching from Monitor to Enforce
Only when the thresholds above hold cleanly:
1. Enable Enforcement on **Cloud Storage** first -> monitor error rates for 48 hours.
2. Enable Enforcement on **Cloud Firestore** second -> monitor permission/appcheck denials for 48 hours.
3. Enable Enforcement on **Firebase Authentication** third -> monitor sign-in/signup completion rates.
4. Optionally enable `enforceAppCheck: true` on sensitive `onCall` functions in `functions/src/index.ts` and redeploy functions.

---

## 5. Release 2 Cleanup (After Custom Claims Are Verified)

Once `scripts/set-admin-claim.ts --apply` has run and super-admin login with refreshed ID token claims (`admin: true`, `role: 'super_admin'`) is confirmed in production:
1. Remove `isTransitionalBootstrapOwnerEmail()` from `firestore.rules` and `storage.rules` (leaving `token.admin == true`, `token.role == 'super_admin'`, and `/admins/{uid}`).
2. Remove `isTransitionalOwnerEmail` fallback from `src/contexts/AuthContext.tsx`, `src/services/silaData.ts`, and `functions/src/notifications.ts`.
3. Re-run `firestore.rules.test.ts`, `storage.rules.test.ts`, and `functions` tests, then deploy functions and rules.
