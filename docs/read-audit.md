# Sila edu — Firestore Read Audit & Dev Instrumentation (Phase 1)

**Scope & Constraint**: Read-only codebase audit and `import.meta.env.DEV`-gated read counter instrumentation. **Zero application logic, query filters, limits, UI behavior, or security rules were changed in this phase.**

---

## 1. Executive Summary & Codebase Inventory

Static scan across all TypeScript/TSX files in `src/` found **211 direct Firestore read call sites** across **8 files** (plus **24 sub-queries** dispatched through the `queryDocsSafe` wrapper at `src/services/googleDriveBackup.ts:299`):

| Metric | Verified Count | Notes |
| --- | ---: | --- |
| Total direct Firestore read call sites | **211** | Verified line-by-line across `src/` |
| `onSnapshot` listeners | **60** | 29 in `src/App.tsx`, 22 in `src/services/silaData.ts`, 5 in `AuthContext.tsx`, 3 in `WorkspaceView.tsx`, 1 in `ListingCommentsPanel.tsx` |
| `getDocs` + `getDocsFromServer` | **53** | 46 `getDocs` + 7 `getDocsFromServer` (plus 24 queries routed through `googleDriveBackup.ts:299`) |
| `getDoc` + `getDocFromServer` + `tx.get` | **98** | 89 `getDoc` + 1 `getDocFromServer` + 8 `tx.get` |
| Collection queries with `limit()` / `limitToLast()` | **19** | 10 in `googleDriveBackup.ts`, 7 in `silaData.ts`, 2 in `App.tsx` (admin logs only) |
| User-facing `App.tsx` `onSnapshot` queries with `limit()` | **0 / 27** | Only the 2 Super Admin log listeners in `src/App.tsx` (`2319`, `2341`) have `limit()` |
| Unbounded or dynamically N-looped read call sites | **90** | Includes unbounded collection queries and `1..N` per-user / per-listing loops |

### Breakdown by File

| File | Call Sites | Breakdown |
| --- | ---: | --- |
| `src/services/silaData.ts` | 154 | 22 `onSnapshot`, 37 `getDocs`, 7 `getDocsFromServer`, 83 `getDoc`, 5 `tx.get` |
| `src/App.tsx` | 29 | 29 `onSnapshot` |
| `src/services/googleDriveBackup.ts` | 11 | 8 `getDocs` (1 helper `queryDocsSafe` w/ 24 callers), 3 `getDoc` |
| `src/contexts/AuthContext.tsx` | 10 | 5 `onSnapshot`, 2 `getDoc`, 3 `tx.get` |
| `src/components/WorkspaceView.tsx` | 3 | 3 `onSnapshot` |
| `src/lib/storageUpload.ts` | 2 | 2 `getDoc` (chunked blob reader) |
| `src/components/ListingCommentsPanel.tsx` | 1 | 1 `onSnapshot` |
| `src/lib/firebase.ts` | 1 | 1 `getDocFromServer` (cold-boot connection check) |

---

## 2. Complete Table of Every Firestore Read Call Site in `src/` (211 Sites)

> Note on `onSnapshot` cleanup: All 60 `onSnapshot` listeners in `src/` return an unsubscribe callback that is invoked inside React `useEffect` cleanup functions on unmount or dependency change. The scale problem is **not** leaked listeners after unmount—it is **always-on boot/global listeners**, **role-agnostic listeners mounted for every user**, **unbounded collection scans**, and **N+1 per-enrollment subcollection listeners**.

| # | File & Line | API | Collection / Path | Query (`where` / `orderBy` / `limit`) | Bounded? | Unsubscribed on Unmount? | Triggered By (Role & Action) |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | `src/App.tsx:653` | `onSnapshot` | `platform_settings/subscriptions` | doc("platform_settings", "subscriptions") | Yes (single doc) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 2 | `src/App.tsx:713` | `onSnapshot` | `platform_settings/app_release` | doc("platform_settings", "app_release") | Yes (single doc) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 3 | `src/App.tsx:753` | `onSnapshot` | `platform_settings/contact_links` | doc("platform_settings", "contact_links") | Yes (single doc) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 4 | `src/App.tsx:786` | `onSnapshot` | `platform_settings/feature_flags` | doc("platform_settings", "feature_flags") | Yes (single doc) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 5 | `src/App.tsx:811` | `onSnapshot` | `platform_settings/remote_variables` | doc("platform_settings", "remote_variables") | Yes (single doc) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 6 | `src/App.tsx:972` | `onSnapshot` | `listings` | Non-admin: `where('status','==','active')`; Super Admin: full collection | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 7 | `src/App.tsx:994` | `onSnapshot` | `reviews` | Non-admin: `where('rating_teaching','in',[1,2,3,4,5])`; Super Admin: full collection | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 8 | `src/App.tsx:1032` | `onSnapshot` | `marketplace_ratings` | Non-admin: `where('target_type','in',['provider','listing'])`; Super Admin: full collection | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All users & guests (App boot always-on) |
| 9 | `src/App.tsx:1082` | `onSnapshot` | `listings` | `where('creator_id', '==', uid)` | **NO** (no `limit()`; bounded per owner) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 10 | `src/App.tsx:1294` | `onSnapshot` | `chats` | Full collection (unfiltered) | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 11 | `src/App.tsx:1308` | `onSnapshot` | `classes_enrollments` | Full collection (unfiltered) | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 12 | `src/App.tsx:1327` | `onSnapshot` | `chats` | `where('student_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 13 | `src/App.tsx:1341` | `onSnapshot` | `chats` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 14 | `src/App.tsx:1355` | `onSnapshot` | `classes_enrollments` | `where('student_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 15 | `src/App.tsx:1367` | `onSnapshot` | `classes_enrollments` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 16 | `src/App.tsx:1379` | `onSnapshot` | `classes_enrollments` | `where('assigned_teacher_uid', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 17 | `src/App.tsx:1391` | `onSnapshot` | `classes_enrollments` | `where('substitute_teacher_uid', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 18 | `src/App.tsx:1405` | `onSnapshot` | `classes_enrollments` | `where('linked_parent_ids', 'array-contains', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All non-admin verified users (always-on) |
| 19 | `src/App.tsx:1570` | `onSnapshot` | `course_groups` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 20 | `src/App.tsx:1582` | `onSnapshot` | `course_groups` | `where('assigned_teacher_uid', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 21 | `src/App.tsx:1594` | `onSnapshot` | `course_groups` | `where('substitute_teacher_uid', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 22 | `src/App.tsx:1606` | `onSnapshot` | `course_groups` | `where('member_ids', 'array-contains', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 23 | `src/App.tsx:1785` | `onSnapshot` | `meeting_rooms` | `where('sender_id', '==', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 24 | `src/App.tsx:1797` | `onSnapshot` | `meeting_rooms` | `where('recipient_ids', 'array-contains', uid)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 25 | `src/App.tsx:1837` | `onSnapshot` | `notifications` | `where('recipient_id', '==', uid), where('is_read', '==', false)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | All verified users (always-on) |
| 26 | `src/App.tsx:2257` | `onSnapshot` | `subscriptions` | `orderBy('created_at', 'desc')` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 27 | `src/App.tsx:2304` | `onSnapshot` | `users` | Full collection (unfiltered) | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 28 | `src/App.tsx:2319` | `onSnapshot` | `user_activity_logs` | `orderBy('created_at', 'desc'), limit(250)` | Yes (`limit(250)`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 29 | `src/App.tsx:2341` | `onSnapshot` | `admin_audit_logs` | `orderBy('created_at', 'desc'), limit(150)` | Yes (`limit(150)`) | Yes (`useEffect` cleanup) | Super Admin only (always-on) |
| 30 | `src/components/ListingCommentsPanel.tsx:63` | `onSnapshot` | `listings/{listingId}/comments` | `where('listing_id', '==', listing.id)` | **NO** (no `limit()`) | Yes (`useEffect` cleanup) | Guest / Any user (expanding comments panel on a listing card) |
| 31 | `src/components/WorkspaceView.tsx:486` | `onSnapshot` | `chats/{selectedChatId}` | doc("chats", selectedChatId) | Yes (single doc) | Yes (`useEffect` cleanup) | Verified user (opening a selected chat missing from `chats` state) |
| 32 | `src/components/WorkspaceView.tsx:612` | `onSnapshot` | `chats/{activeChatId}/messages` | `orderBy('created_at', 'asc')` | **NO** (loads full message history; no `limit()`) | Yes (`useEffect` cleanup) | Verified user / Admin (Workspace -> Chats tab with chat open) |
| 33 | `src/components/WorkspaceView.tsx:726` | `onSnapshot` | `subscriptions` | `where('user_id', '==', firebaseUser.uid)` | **NO** (no `limit()`; bounded per user by historical subs) | Yes (`useEffect` cleanup) | Verified user (Workspace mounted) |
| 34 | `src/contexts/AuthContext.tsx:537` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Signed-in user (auth state restore / sign-in) |
| 35 | `src/contexts/AuthContext.tsx:567` | `onSnapshot` | `users/{uid}` | doc("users", uid) | Yes (single doc) | Yes (`useEffect` cleanup) | Signed-in user (AuthContext always-on) |
| 36 | `src/contexts/AuthContext.tsx:648` | `onSnapshot` | `users/{uid}/private/info` | doc("users", uid, "private", "info") | Yes (single doc) | Yes (`useEffect` cleanup) | Signed-in user (AuthContext always-on) |
| 37 | `src/contexts/AuthContext.tsx:677` | `onSnapshot` | `users/{uid}/payment/info` | doc("users", uid, "payment", "info") | Yes (single doc) | Yes (`useEffect` cleanup) | Signed-in user (AuthContext always-on) |
| 38 | `src/contexts/AuthContext.tsx:693` | `onSnapshot` | `users/{uid}/private/moderation` | doc("users", uid, "private", "moderation") | Yes (single doc) | Yes (`useEffect` cleanup) | Signed-in user (AuthContext always-on) |
| 39 | `src/contexts/AuthContext.tsx:723` | `onSnapshot` | `admins/{uid}` | doc("admins", uid) | Yes (single doc) | Yes (`useEffect` cleanup) | Signed-in user (AuthContext always-on admin check) |
| 40 | `src/contexts/AuthContext.tsx:851` | `getDoc` | `usernames/moftah_admin` | doc("usernames", "moftah_admin") | Yes (single doc) | N/A (one-time) | Owner/Super Admin (initial admin bootstrap) |
| 41 | `src/contexts/AuthContext.tsx:1775` | `tx.get` | `usernames/{cleanUsername}` | tx.get(doc("usernames", cleanUsername)) | Yes (single doc) | N/A (one-time) | Signed-in user (changing username) |
| 42 | `src/contexts/AuthContext.tsx:1776` | `tx.get` | `users/{uid}` | tx.get(doc("users", uid)) | Yes (single doc) | N/A (one-time) | Signed-in user (changing username) |
| 43 | `src/contexts/AuthContext.tsx:1793` | `tx.get` | `usernames/{existingUserUsername}` | tx.get(doc("usernames", existingUserUsername)) | Yes (single doc) | N/A (one-time) | Signed-in user (cleaning up old username) |
| 44 | `src/lib/firebase.ts:47` | `getDocFromServer` | `test/connection` | doc("test", "connection") | Yes (single doc) | N/A (one-time) | All users & guests (cold boot `testConnection()`) |
| 45 | `src/lib/storageUpload.ts:803` | `getDoc` | `stored_files/{fileId}` | doc("stored_files", fileId) | Yes (single doc) | N/A (one-time) | Authenticated user (downloading stored attachment/receipt) |
| 46 | `src/lib/storageUpload.ts:822` | `getDoc` | `stored_files/{fileId}/chunks/{idx}` | doc("stored_files", fileId, "chunks", idx) (batched loop over `chunk_count`) | Bounded per file (`chunk_count`, batch size 8; N reads per file) | N/A (one-time) | Authenticated user (downloading chunked attachment/receipt) |
| 47 | `src/services/googleDriveBackup.ts:299` | `getDocs` | `Dynamic` (`queryDocsSafe` helper) | 24 queries dispatched (17 bounded `limit(200..2000)`, 7 unbounded — see Section 2.1) | Mixed (17 bounded / 7 unbounded) | N/A (one-time) | Verified user (Drive backup) & Super Admin (Platform backup) |
| 48 | `src/services/googleDriveBackup.ts:328` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (Personal Drive backup) |
| 49 | `src/services/googleDriveBackup.ts:339` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") | Yes (single doc) | N/A (one-time) | Verified user (Personal Drive backup) |
| 50 | `src/services/googleDriveBackup.ts:558` | `getDoc` | `users/{userUid}/private/info` | doc("users", userUid, "private", "info") (N users loop) | Bounded per user (N users total) | N/A (one-time) | Super Admin (Full Platform Drive backup) |
| 51 | `src/services/googleDriveBackup.ts:566` | `getDocs` | `users/{userUid}/children` | `where('parent_id', '==', userUid)` (N users loop) | **NO** (no `limit()`, N users) | N/A (one-time) | Super Admin (Full Platform Drive backup) |
| 52 | `src/services/googleDriveBackup.ts:586` | `getDocs` | `listings/{listingId}/comments` | `where('listing_id', '==', listingId), limit(200)` (N listings loop) | Yes (`limit(200)` per listing) | N/A (one-time) | Super Admin (Full Platform Drive backup) |
| 53 | `src/services/googleDriveBackup.ts:603` | `getDocs` | `chats/{chatId}/messages` | `orderBy('created_at', 'asc'), limit(500)` (N chats loop) | Yes (`limit(500)` per chat) | N/A (one-time) | Super Admin (Full Platform Drive backup) |
| 54 | `src/services/googleDriveBackup.ts:1097` | `getDocs` | `listings` | `where('creator_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Verified user (Drive backup restore) |
| 55 | `src/services/googleDriveBackup.ts:1245` | `getDocs` | `course_groups` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Provider (Drive backup restore) |
| 56 | `src/services/googleDriveBackup.ts:1841` | `getDocs` | `listings` | `where('creator_id', '==', cleanUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (restore single user backup) |
| 57 | `src/services/googleDriveBackup.ts:1942` | `getDocs` | `course_groups` | `where('provider_id', '==', cleanUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (restore single user backup) |
| 58 | `src/services/silaData.ts:460` | `getDoc` | `notifications/{id}` | doc("notifications", id) | Yes (single doc) | N/A (one-time) | Any verified user (dedup check in `createNotification`) |
| 59 | `src/services/silaData.ts:519` | `tx.get` | `users/{uid}` | tx.get(doc("users", uid)) | Yes (single doc) | N/A (one-time) | Signed-in user (`recordUserLoginTimestamp`) |
| 60 | `src/services/silaData.ts:520` | `tx.get` | `users/{uid}/private/info` | tx.get(doc("users", uid, "private", "info")) | Yes (single doc) | N/A (one-time) | Signed-in user (`recordUserLoginTimestamp`) |
| 61 | `src/services/silaData.ts:608` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Signed-in user (`ensureUserFirestoreRecord` on login) |
| 62 | `src/services/silaData.ts:616` | `getDoc` | `usernames/{candidateUsername}` | doc("usernames", candidateUsername) | Yes (single doc) | N/A (one-time) | New user (`ensureUserFirestoreRecord`) |
| 63 | `src/services/silaData.ts:649` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") | Yes (single doc) | N/A (one-time) | New user (`ensureUserFirestoreRecord`) |
| 64 | `src/services/silaData.ts:690` | `getDoc` | `usernames/{existingUname}` | doc("usernames", existingUname) | Yes (single doc) | N/A (one-time) | Existing user (`ensureUserFirestoreRecord` backfill) |
| 65 | `src/services/silaData.ts:719` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") | Yes (single doc) | N/A (one-time) | Existing user (`ensureUserFirestoreRecord` login update) |
| 66 | `src/services/silaData.ts:870` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Any user (`fetchPublicUserProfile` via modals/lookups/admin) |
| 67 | `src/services/silaData.ts:929` | `getDoc` | `users/{providerUid}/payment/info` | doc("users", providerUid, "payment", "info") | Yes (single doc) | N/A (one-time) | Student/User (`fetchProviderPaymentInfo` in booking/chat) |
| 68 | `src/services/silaData.ts:968` | `getDoc` | `users/{uid}/private/moderation` | doc("users", uid, "private", "moderation") | Yes (single doc) | N/A (one-time) | Super Admin (`fetchUserModerationInfo`) |
| 69 | `src/services/silaData.ts:1090` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Student/Provider (`createListing` quota check) |
| 70 | `src/services/silaData.ts:1373` | `getDoc` | `listings/{listingId}` | doc("listings", listingId) | Yes (single doc) | N/A (one-time) | Owner/Admin (`updateListingStatus` & auto-expire) |
| 71 | `src/services/silaData.ts:1447` | `getDoc` | `listings/{listingId}` | doc("listings", listingId) | Yes (single doc) | N/A (one-time) | Owner/Admin (`removeListing`) |
| 72 | `src/services/silaData.ts:1529` | `getDoc` | `users/{owner.uid}` | doc("users", owner.uid) | Yes (single doc) | N/A (one-time) | Provider/Admin (`renewPaidListing`) |
| 73 | `src/services/silaData.ts:1631` | `getDoc` | `platform_settings/subscriptions` | doc("platform_settings", "subscriptions") | Yes (single doc) | N/A (one-time) | Super Admin (`ensureDefaultSubscriptionSettings`) |
| 74 | `src/services/silaData.ts:1741` | `getDoc` | `platform_settings/subscriptions` | doc("platform_settings", "subscriptions") | Yes (single doc) | N/A (one-time) | Super Admin (`saveSubscriptionSettingPatch`) |
| 75 | `src/services/silaData.ts:1922` | `getDoc` | `platform_settings/app_release` | doc("platform_settings", "app_release") | Yes (single doc) | N/A (one-time) | Super Admin (`ensureDefaultAppReleaseConfig`) |
| 76 | `src/services/silaData.ts:1997` | `getDoc` | `platform_settings/app_release` | doc("platform_settings", "app_release") | Yes (single doc) | N/A (one-time) | Super Admin (`saveAppReleaseConfigPatch`) |
| 77 | `src/services/silaData.ts:2137` | `getDoc` | `platform_settings/contact_links` | doc("platform_settings", "contact_links") | Yes (single doc) | N/A (one-time) | Super Admin (`saveContactLinksPatch`) |
| 78 | `src/services/silaData.ts:2215` | `getDoc` | `platform_settings/feature_flags` | doc("platform_settings", "feature_flags") | Yes (single doc) | N/A (one-time) | Super Admin (`ensureDefaultFeatureFlagsConfig`) |
| 79 | `src/services/silaData.ts:2260` | `getDoc` | `platform_settings/feature_flags` | doc("platform_settings", "feature_flags") | Yes (single doc) | N/A (one-time) | Super Admin (`saveFeatureFlagPatch`) |
| 80 | `src/services/silaData.ts:2346` | `getDoc` | `platform_settings/remote_variables` | doc("platform_settings", "remote_variables") | Yes (single doc) | N/A (one-time) | Super Admin (`ensureDefaultRemoteVariablesConfig`) |
| 81 | `src/services/silaData.ts:2380` | `getDoc` | `platform_settings/remote_variables` | doc("platform_settings", "remote_variables") | Yes (single doc) | N/A (one-time) | Super Admin (`saveRemoteVariablesPatch`) |
| 82 | `src/services/silaData.ts:2504` | `getDoc` | `platform_settings/soft_delete_defaults` | doc("platform_settings", "soft_delete_defaults") | Yes (single doc) | N/A (one-time) | Super Admin (`fetchSoftDeleteDefaults`) |
| 83 | `src/services/silaData.ts:2593` | `onSnapshot` | `platform_settings/soft_delete_defaults` | doc("platform_settings", "soft_delete_defaults") | Yes (single doc) | Yes (caller `useEffect` in AdminDashboard/Subscribers/Recovery) | Super Admin (`subscribeSoftDeleteDefaults` in Admin panels) |
| 84 | `src/services/silaData.ts:2669` | `getDoc` | `verified_payments/{claimId}` | doc("verified_payments", claimId) | Yes (single doc) | N/A (one-time) | Provider (`verifyAndActivateSmartSubscription`) |
| 85 | `src/services/silaData.ts:2777` | `getDoc` | `users/{user_id}` | doc("users", subscription.user_id) | Yes (single doc) | N/A (one-time) | Super Admin (`adminApproveSubscription`) |
| 86 | `src/services/silaData.ts:2896` | `getDoc` | `users/{user_id}` | doc("users", subscription.user_id) | Yes (single doc) | N/A (one-time) | Super Admin (`adminRejectSubscription`) |
| 87 | `src/services/silaData.ts:2981` | `getDoc` | `users/{user_id}` | doc("users", subscription.user_id) | Yes (single doc) | N/A (one-time) | Super Admin (`adminExpireSubscription`) |
| 88 | `src/services/silaData.ts:3065` | `getDoc` | `users/{userId}` | doc("users", userId) | Yes (single doc) | N/A (one-time) | Super Admin (`adminVerifyUser`) |
| 89 | `src/services/silaData.ts:3209` | `getDoc` | `chats/{legacyChatId}` | doc("chats", legacyChatId) | Yes (single doc) | N/A (one-time) | Verified user (`startOrOpenChat` legacy check) |
| 90 | `src/services/silaData.ts:3240` | `getDoc` | `chats/{chatId}` | doc("chats", chatId) | Yes (single doc) | N/A (one-time) | Verified user (`startOrOpenChat`) |
| 91 | `src/services/silaData.ts:3468` | `getDocs` | `chats/{chatId}/messages` | `orderBy('created_at', 'desc'), limit(5)` | Yes (`limit(5)`) | N/A (one-time) | Verified user (`deleteChatMessage` refresh `last_message`) |
| 92 | `src/services/silaData.ts:3499` | `getDoc` | `chats/{chatId}` | doc("chats", chatId) | Yes (single doc) | N/A (one-time) | Verified user (`deleteChatForParticipant`) |
| 93 | `src/services/silaData.ts:3531` | `getDocs` | `chats/{chatId}/messages` | Full subcollection (unfiltered) | **NO** (no `limit()`) | N/A (one-time) | Verified user (both sides deleted chat -> purge) |
| 94 | `src/services/silaData.ts:3627` | `getDocs` | `chats/{chatId}/messages` | Full subcollection (unfiltered) | **NO** (no `limit()`) | N/A (one-time) | Admin/User (`deleteChatPermanently`) |
| 95 | `src/services/silaData.ts:3844` | `getDoc` | `listings/{listing_id}` | doc("listings", listing_id) | Yes (single doc) | N/A (one-time) | Student/Provider (`createEnrollmentFromBooking`) |
| 96 | `src/services/silaData.ts:4185` | `getDoc` | `classes_enrollments/{enrollmentId}/vault/meeting` | doc("classes_enrollments", id, "vault", "meeting") | Yes (single doc) | N/A (one-time) | Student/Provider/Teacher (`unlockAndDecryptMeetingLink`) |
| 97 | `src/services/silaData.ts:4376` | `getDocs` | `users/{parentId}/children` | `where('parent_id', '==', parentId)` | **NO** (no `limit()`; bounded per parent) | N/A (one-time) | Parent/User (`fetchUserChildren` in Workspace Profile & Drive backup) |
| 98 | `src/services/silaData.ts:4403` | `getDocs` | `user_activity_logs` | `where('user_id', '==', userId), limit(safeLimit)` (default 200, max 500) | Yes (`limit(<=500)`) | N/A (one-time) | Verified user (`fetchUserActivityLogs` in Workspace Profile) |
| 99 | `src/services/silaData.ts:4435` | `getDocs` | `user_activity_logs` | `orderBy('created_at','desc'), startAfter(...), limit(safeLimit)` (default 200) | Yes (`limit(<=500)`) | N/A (one-time) | Super Admin (`fetchMoreAdminActivityLogs` load more) |
| 100 | `src/services/silaData.ts:4472` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`syncUserListingsPublicSnapshot`) |
| 101 | `src/services/silaData.ts:4480` | `getDocs` | `listings` | `where('creator_id', '==', uid), limit(400)` | Yes (`limit(400)`) | N/A (one-time) | Provider (`syncUserListingsPublicSnapshot`) |
| 102 | `src/services/silaData.ts:4783` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`updateUserProfileFields`) |
| 103 | `src/services/silaData.ts:4789` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`updateUserProfileFields` post-create) |
| 104 | `src/services/silaData.ts:4859` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`skipProfileOnboarding`) |
| 105 | `src/services/silaData.ts:4865` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`skipProfileOnboarding` post-create) |
| 106 | `src/services/silaData.ts:4904` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`switchStandardRole`) |
| 107 | `src/services/silaData.ts:4910` | `getDoc` | `users/{uid}` | doc("users", uid) | Yes (single doc) | N/A (one-time) | Verified user (`switchStandardRole` post-create) |
| 108 | `src/services/silaData.ts:4991` | `getDoc` | `usernames/{username}` | doc("usernames", username) | Yes (single doc) | N/A (one-time) | User (`isUsernameTaken` in onboarding/profile/settings) |
| 109 | `src/services/silaData.ts:5005` | `getDoc` | `admins/{currentUid}` | doc("admins", uid) | Yes (single doc) | N/A (one-time) | User (`isUsernameTaken` admin check) |
| 110 | `src/services/silaData.ts:5013` | `getDocs` | `users` | `where('usernameNormalized', '==', username), limit(5)` | Yes (`limit(5)`) | N/A (one-time) | Super Admin (`isUsernameTaken`) |
| 111 | `src/services/silaData.ts:5024` | `getDocs` | `users` | `where('role', 'in', ['instructor', 'academy'])` | **NO** (scans ALL providers!) | N/A (one-time) | Non-admin verified user (`isUsernameTaken` fallback) |
| 112 | `src/services/silaData.ts:5107` | `getDoc` | `usernames/{cleanUsername}` | doc("usernames", cleanUsername) | Yes (single doc) | N/A (one-time) | Guest/User (`resolveIdentifierToEmail` on username login) |
| 113 | `src/services/silaData.ts:5148` | `tx.get` | `usernames/{cleanUsername}` | tx.get(doc("usernames", cleanUsername)) | Yes (single doc) | N/A (one-time) | Verified user (`claimOrUpdateUsernameAndRecovery`) |
| 114 | `src/services/silaData.ts:5149` | `tx.get` | `users/{uid}` | tx.get(doc("users", uid)) | Yes (single doc) | N/A (one-time) | Verified user (`claimOrUpdateUsernameAndRecovery`) |
| 115 | `src/services/silaData.ts:5171` | `tx.get` | `usernames/{prevName}` | tx.get(doc("usernames", prevName)) (loop) | Bounded per user (previous names) | N/A (one-time) | Verified user (`claimOrUpdateUsernameAndRecovery`) |
| 116 | `src/services/silaData.ts:5308` | `getDoc` | `users/{userId}` | doc("users", userId) | Yes (single doc) | N/A (one-time) | Super Admin (`adminUpdateUserRole`) |
| 117 | `src/services/silaData.ts:5358` | `getDoc` | `users/{userId}` | doc("users", userId) | Yes (single doc) | N/A (one-time) | Super Admin (`adminUpdateUserQuota`) |
| 118 | `src/services/silaData.ts:5508` | `getDocs` | `listings` | `where('creator_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminModerateUserAccount`) |
| 119 | `src/services/silaData.ts:5784` | `getDoc` | `listings/{listingId}` | doc("listings", listingId) | Yes (single doc) | N/A (one-time) | Super Admin (`adminUpdateListingDuration`) |
| 120 | `src/services/silaData.ts:5868` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") | Yes (single doc) | N/A (one-time) | Super Admin (`adminFetchUserPrivateInfo`) |
| 121 | `src/services/silaData.ts:5910` | `getDoc` | `reviews/{reviewId}` | doc("reviews", reviewId) | Yes (single doc) | N/A (one-time) | Super Admin (`adminDeleteReview`) |
| 122 | `src/services/silaData.ts:6438` | `getDoc` | `group_invites/{existingInviteCode}` | doc("group_invites", existingInviteCode) | Yes (single doc) | N/A (one-time) | Provider (`updateCourseGroup` invite sync) |
| 123 | `src/services/silaData.ts:6635` | `getDoc` | `course_groups/{groupId}` | doc("course_groups", groupId) | Yes (single doc) | N/A (one-time) | Provider/Admin (`deleteCourseGroup`) |
| 124 | `src/services/silaData.ts:6683` | `getDoc` | `usernames/{clean}` | doc("usernames", clean) | Yes (single doc) | N/A (one-time) | Provider/User (`lookupUserByUsername`) |
| 125 | `src/services/silaData.ts:6737` | `getDoc` | `usernames/{uname}` | doc("usernames", uname) (batch <=20/chunk) | Bounded per input list | N/A (one-time) | Academy/Provider (`lookupUsersByUsernamesBatch`) |
| 126 | `src/services/silaData.ts:6800` | `getDoc` | `email_lookup/{emailHash}` | doc("email_lookup", emailHash) | Yes (single doc) | N/A (one-time) | User (`syncUserEmailLookupIndex`) |
| 127 | `src/services/silaData.ts:6830` | `getDoc` | `email_lookup/{emailHash}` | doc("email_lookup", emailHash) | Yes (single doc) | N/A (one-time) | Academy/Provider (`lookupUserByEmail`) |
| 128 | `src/services/silaData.ts:6935` | `getDocs` | `users` | `where('role', 'in', ['instructor', 'academy'])` | **NO** (reads ALL instructors & academies!) | N/A (one-time) | All verified users (`MyPageView` & `ClassroomView` mount) |
| 129 | `src/services/silaData.ts:7568` | `getDoc` | `meeting_rooms/{roomId}/vault/link` | doc("meeting_rooms", roomId, "vault", "link") | Yes (single doc) | N/A (one-time) | Verified user (`unlockAndDecryptMeetingRoomLink`) |
| 130 | `src/services/silaData.ts:7619` | `getDoc` | `marketplace_ratings/{ratingId}` | doc("marketplace_ratings", ratingId) | Yes (single doc) | N/A (one-time) | Verified user (`upsertMarketplaceRating`) |
| 131 | `src/services/silaData.ts:7647` | `getDocs` | `classes_enrollments` | `where('student_id', '==', rater.uid)` | **NO** (no `limit()`) | N/A (one-time) | Student (`upsertMarketplaceRating` eligibility check) |
| 132 | `src/services/silaData.ts:7758` | `getDoc` | `marketplace_ratings/{ratingId}` | doc("marketplace_ratings", ratingId) | Yes (single doc) | N/A (one-time) | Super Admin (`deleteMarketplaceRating`) |
| 133 | `src/services/silaData.ts:7892` | `getDocs` | `admin_audit_logs` | `orderBy('created_at', 'desc'), limit(maxLogs)` (default 150) | Yes (`limit(maxLogs)`) | N/A (one-time) | Super Admin (`fetchAdminAuditLogs`) |
| 134 | `src/services/silaData.ts:7968` | `getDocs` | `subscriptions` | `where('user_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`fetchUserSubscriptions`) |
| 135 | `src/services/silaData.ts:7999` | `getDocs` | `users/{uid}/children` | Full subcollection | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 136 | `src/services/silaData.ts:8000` | `getDocs` | `subscriptions` | `where('user_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 137 | `src/services/silaData.ts:8001` | `getDocs` | `listings` | `where('creator_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 138 | `src/services/silaData.ts:8002` | `getDocs` | `chats` | `where('student_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 139 | `src/services/silaData.ts:8003` | `getDocs` | `chats` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 140 | `src/services/silaData.ts:8004` | `getDocs` | `classes_enrollments` | `where('student_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 141 | `src/services/silaData.ts:8005` | `getDocs` | `classes_enrollments` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 142 | `src/services/silaData.ts:8006` | `getDocs` | `course_groups` | `where('provider_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 143 | `src/services/silaData.ts:8007` | `getDocs` | `meeting_rooms` | `where('sender_id', '==', uid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminInspectUserByUid`) |
| 144 | `src/services/silaData.ts:8320` | `getDocs` | `listings` | `where('creator_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 145 | `src/services/silaData.ts:8340` | `getDocs` | `course_groups` | `where('provider_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 146 | `src/services/silaData.ts:8357` | `getDocs` | `meeting_rooms` | `where('sender_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 147 | `src/services/silaData.ts:8375` | `getDocs` | `chats` | `where('student_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 148 | `src/services/silaData.ts:8376` | `getDocs` | `chats` | `where('provider_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 149 | `src/services/silaData.ts:8413` | `getDocs` | `classes_enrollments` | `where('student_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 150 | `src/services/silaData.ts:8414` | `getDocs` | `classes_enrollments` | `where('provider_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminSoftDeleteUser`) |
| 151 | `src/services/silaData.ts:8512` | `getDocs` | `listings` | `where('creator_id', '==', targetUid)` | **NO** (no `limit()`) | N/A (one-time) | Super Admin (`adminRecoverUserAccount`) |
| 152 | `src/services/silaData.ts:9276` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") (N users, chunks of 15) | **NO** (1 read per user in DB) | N/A (one-time) | Super Admin (`AdminSubscribersPanel` mount / refresh) |
| 153 | `src/services/silaData.ts:9637` | `onSnapshot` | `classes_enrollments/{enrollmentId}/lesson_logs` | Optional `where('assigned_teacher_uid','==',uid)` or `orderBy('session_number','desc')` | **NO** (no `limit()`; N+1 per enrollment) | Yes (caller `useEffect` cleanup) | Student / Parent / Teacher / Academy (`ClassroomView` sub-panels) |
| 154 | `src/services/silaData.ts:9664` | `getDocs` | `classes_enrollments/{enrollmentId}/lesson_logs` | Optional `where('assigned_teacher_uid','==',uid)` or full subcollection | **NO** (no `limit()`) | N/A (one-time) | Teacher / Academy (`fetchEnrollmentLessonLogs`) |
| 155 | `src/services/silaData.ts:9679` | `onSnapshot` | `classes_enrollments/{enrollmentId}/teacher_dossier/private` | doc("classes_enrollments", id, "teacher_dossier", "private") | Yes (single doc; N+1 per enrollment) | Yes (caller `useEffect` cleanup) | Instructor & Academy (`TeacherClassroomDashboard` / `AcademyClassroomDashboard`) |
| 156 | `src/services/silaData.ts:9725` | `onSnapshot` | `classes_enrollments/{enrollmentId}/teacher_dossier/teacher_notes` | doc("classes_enrollments", id, "teacher_dossier", "teacher_notes") | Yes (single doc; N+1 per enrollment) | Yes (caller `useEffect` cleanup) | Academy & Assigned Teacher (`AcademyClassroomDashboard` / `AcademyAssignedTeacherPanel`) |
| 157 | `src/services/silaData.ts:9822` | `getDocs` | `classes_enrollments/{enrollmentId}/lesson_logs` | Full subcollection (unfiltered) | **NO** (no `limit()`) | N/A (one-time) | Student/Teacher (`recordStudentAutoAttendance`) |
| 158 | `src/services/silaData.ts:10392` | `onSnapshot` | `academy_teachers` | `where('academy_id', '==', academyUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Academy (`ClassroomView` + `AcademyClassroomDashboard` — mounted twice!) |
| 159 | `src/services/silaData.ts:10433` | `onSnapshot` | `academy_teachers` | `where('teacher_uid', '==', teacherUid)` | **NO** (no `limit()`) | Yes (`AcademyAssignedTeacherPanel` returns combined unsub) | All non-academy verified roles (`AcademyAssignedTeacherPanel` in `ClassroomView`) |
| 160 | `src/services/silaData.ts:10448` | `onSnapshot` | `academy_teachers` | `where('invited_uid', '==', teacherUid)` | **NO** (no `limit()`) | Yes (`AcademyAssignedTeacherPanel` returns combined unsub) | All non-academy verified roles (`AcademyAssignedTeacherPanel` in `ClassroomView`) |
| 161 | `src/services/silaData.ts:10473` | `getDoc` | `academy_invite_codes/{candidate}` | doc("academy_invite_codes", candidate) (up to 6 retries) | Bounded (<=6 reads) | N/A (one-time) | Academy (`allocateUniqueAcademyJoinCode`) |
| 162 | `src/services/silaData.ts:10657` | `getDocs` | `classes_enrollments` | `where('provider_id','==',academyUid), where('assigned_teacher_id','==',id)` | **NO** (no `limit()`) | N/A (one-time) | Academy (`syncLinkedTeacherToEnrollments`) |
| 163 | `src/services/silaData.ts:10684` | `getDocs` | `classes_enrollments/{enrId}/lesson_logs` | Full subcollection (per matched enrollment) | **NO** (no `limit()`) | N/A (one-time) | Academy (`syncLinkedTeacherToEnrollments`) |
| 164 | `src/services/silaData.ts:10704` | `getDoc` | `classes_enrollments/{enrId}/teacher_dossier/teacher_notes` | doc(..., "teacher_dossier", "teacher_notes") (per matched enrollment) | Yes (single doc per enr) | N/A (one-time) | Academy (`syncLinkedTeacherToEnrollments`) |
| 165 | `src/services/silaData.ts:10743` | `getDocs` | `course_groups` | `where('provider_id','==',academyUid), where('assigned_teacher_id','==',id)` | **NO** (no `limit()`) | N/A (one-time) | Academy (`syncLinkedTeacherToCourseGroups`) |
| 166 | `src/services/silaData.ts:10926` | `getDoc` | `academy_invite_codes/{joinCode}` | doc("academy_invite_codes", joinCode) | Yes (single doc) | N/A (one-time) | Academy (`updateAcademyTeacher` code sync) |
| 167 | `src/services/silaData.ts:10993` | `getDoc` | `academy_teachers/{teacherId}` | doc("academy_teachers", teacherId) | Yes (single doc) | N/A (one-time) | Academy (`deleteAcademyTeacher`) |
| 168 | `src/services/silaData.ts:11083` | `getDoc` | `academy_invite_codes/{normalized}` | doc("academy_invite_codes", normalized) | Yes (single doc) | N/A (one-time) | Teacher (`redeemAcademyJoinCode`) |
| 169 | `src/services/silaData.ts:11119` | `getDoc` | `academy_teachers/{teacherDocId}` | doc("academy_teachers", teacherDocId) | Yes (single doc) | N/A (one-time) | Teacher (`redeemAcademyJoinCode`) |
| 170 | `src/services/silaData.ts:11179` | `getDoc` | `chats/{chatId}` | doc("chats", chatId) | Yes (single doc) | N/A (one-time) | Academy/Teacher (`startOrOpenAcademyTeacherChat`) |
| 171 | `src/services/silaData.ts:11441` | `getDocs` | `classes_enrollments/{enrId}/lesson_logs` | Full subcollection | **NO** (no `limit()`) | N/A (one-time) | Academy (`assignTeacherToEnrollment`) |
| 172 | `src/services/silaData.ts:11469` | `getDoc` | `classes_enrollments/{enrId}/teacher_dossier/teacher_notes` | doc(..., "teacher_dossier", "teacher_notes") | Yes (single doc) | N/A (one-time) | Academy (`assignTeacherToEnrollment`) |
| 173 | `src/services/silaData.ts:11713` | `getDoc` | `parent_student_link_codes/{candidate}` | doc("parent_student_link_codes", candidate) (up to 12 retries) | Bounded (<=12 reads) | N/A (one-time) | Student/Teacher/Academy (`generateParentStudentLinkCode`) |
| 174 | `src/services/silaData.ts:11818` | `onSnapshot` | `parent_student_link_codes` | `where('student_uid', '==', studentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Student (`ParentLinkCodeGeneratorCard` in `ClassroomView`) |
| 175 | `src/services/silaData.ts:11846` | `onSnapshot` | `parent_student_link_codes` | `where('created_by_uid', '==', creatorUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Teacher/Academy (`ParentLinkCodeGeneratorCard` when mounted) |
| 176 | `src/services/silaData.ts:11874` | `onSnapshot` | `parent_student_links` | `where('parent_uid', '==', parentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | All non-admin verified users (`App.tsx` always-on) |
| 177 | `src/services/silaData.ts:11903` | `onSnapshot` | `parent_student_links` | `where('student_uid', '==', studentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | All non-admin verified users (`App.tsx` always-on) + Student (`ParentLinkCodeGeneratorCard` duplicate) |
| 178 | `src/services/silaData.ts:11939` | `getDoc` | `parent_student_link_codes/{code}` | doc("parent_student_link_codes", code) | Yes (single doc) | N/A (one-time) | Parent (`redeemParentLinkCode`) |
| 179 | `src/services/silaData.ts:11973` | `getDoc` | `parent_student_links/{linkId}` | doc("parent_student_links", linkId) | Yes (single doc) | N/A (one-time) | Parent (`redeemParentLinkCode`) |
| 180 | `src/services/silaData.ts:12774` | `getDoc` | `course_groups/{groupId}/vault/meeting` | doc("course_groups", groupId, "vault", "meeting") | Yes (single doc) | N/A (one-time) | Group member/provider/teacher (`unlockAndDecryptCourseGroupLink`) |
| 181 | `src/services/silaData.ts:13053` | `onSnapshot` | `student_evaluations` | `where('teacher_uid', '==', teacherUid)` | **NO** (no `limit()`) | Yes (`App.tsx` returns `[unsubOwn, unsubOriginal]`) | All verified users (`App.tsx` always-on, regardless of role) |
| 182 | `src/services/silaData.ts:13065` | `onSnapshot` | `student_evaluations` | `where('original_teacher_uid', '==', teacherUid)` | **NO** (no `limit()`) | Yes (`App.tsx` returns `[unsubOwn, unsubOriginal]`) | All verified users (`App.tsx` always-on, regardless of role) |
| 183 | `src/services/silaData.ts:13095` | `onSnapshot` | `student_evaluations` | `where('academy_id', '==', academyUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Academy only (`App.tsx` always-on) |
| 184 | `src/services/silaData.ts:13121` | `onSnapshot` | `student_evaluations` | `where('student_id', '==', studentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Student only (`App.tsx` always-on) |
| 185 | `src/services/silaData.ts:13400` | `getDoc` | `course_groups/{groupId}/attendance_logs/{logId}` | doc("course_groups", groupId, "attendance_logs", logId) | Yes (single doc) | N/A (one-time) | Student (`recordCourseGroupAutoAttendance`) |
| 186 | `src/services/silaData.ts:13451` | `onSnapshot` | `course_groups/{groupId}/attendance_logs` | Full subcollection (unfiltered) | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Teacher/Academy (`StudentEvaluationModal` open) |
| 187 | `src/services/silaData.ts:13573` | `onSnapshot` | `session_quality_feedback` | `where('student_id', '==', studentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Student only (`App.tsx` always-on) |
| 188 | `src/services/silaData.ts:13599` | `onSnapshot` | `session_quality_feedback` | `where('academy_id', '==', academyUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Academy only (`App.tsx` always-on) |
| 189 | `src/services/silaData.ts:13635` | `onSnapshot` | `course_groups/{groupId}/messages` | `orderBy('createdAt', 'asc'), limitToLast(safeLimit)` (default 50) | Yes (`limitToLast(50)`) | Yes (caller `useEffect` cleanup) | Group member/staff (`CourseGroupChatDrawer` open) |
| 190 | `src/services/silaData.ts:13835` | `onSnapshot` | `course_groups/{groupId}/point_events` | `where('monthKey', '==', monthKey)` | **NO** (no `limit()`; scoped to 1 month) | Yes (caller `useEffect` cleanup) | Group member/staff (`GroupLeaderboardWidget` per group in `ClassroomView`) |
| 191 | `src/services/silaData.ts:13893` | `getDoc` | `course_groups/{groupId}/point_events/{eventId}` | doc("course_groups", groupId, "point_events", eventId) | Yes (single doc) | N/A (one-time) | Teacher/Academy (`awardGroupStudentPoints`) |
| 192 | `src/services/silaData.ts:13965` | `getDocs` | `course_groups` | `where('provider_id','==',providerId), where('member_ids','array-contains',studentId)` | **NO** (no `limit()`) | N/A (one-time) | Teacher/Academy (`syncHomeworkPointsForStudent`) |
| 193 | `src/services/silaData.ts:14054` | `onSnapshot` | `support_tickets` | `where('studentId', '==', studentUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Student only (`App.tsx` always-on) |
| 194 | `src/services/silaData.ts:14079` | `onSnapshot` | `support_tickets` | `where('academyId', '==', academyUid)` | **NO** (no `limit()`) | Yes (caller `useEffect` cleanup) | Academy only (`App.tsx` always-on) |
| 195 | `src/services/silaData.ts:14272` | `getDoc` | `group_invites/{candidate}` | doc("group_invites", candidate) (up to 8 retries) | Bounded (<=8 reads) | N/A (one-time) | Provider (`allocateUniqueGroupInviteCode`) |
| 196 | `src/services/silaData.ts:14298` | `getDoc` | `listings/{listingId}` | doc("listings", listingId) | Yes (single doc) | N/A (one-time) | Provider (`resolveListingPricingForInvite`) |
| 197 | `src/services/silaData.ts:14370` | `getDoc` | `group_invites/{code}` | doc("group_invites", code) | Yes (single doc) | N/A (one-time) | Provider (`ensureCourseGroupInviteCode`) |
| 198 | `src/services/silaData.ts:14426` | `getDoc` | `group_invites/{existingCode}` | doc("group_invites", existingCode) | Yes (single doc) | N/A (one-time) | Provider (`toggleCourseGroupInviteActive`) |
| 199 | `src/services/silaData.ts:14520` | `getDoc` | `group_invites/{code}` | doc("group_invites", code) | Yes (single doc) | N/A (one-time) | Guest/Student (`lookupGroupInvitePreview` via `?invite=`) |
| 200 | `src/services/silaData.ts:14584` | `getDoc` | `listings/{invite.listingId}` | doc("listings", invite.listingId) | Yes (single doc) | N/A (one-time) | Student (`bookFreeTrialFromGroupInvite`) |
| 201 | `src/services/silaData.ts:14722` | `getDoc` | `chats/{chatId}` | doc("chats", chatId) | Yes (single doc) | N/A (one-time) | Student (`requestJoinGroupFromInvite`) |
| 202 | `src/services/silaData.ts:14745` | `getDoc` | `listings/{invite.listingId}` | doc("listings", invite.listingId) | Yes (single doc) | N/A (one-time) | Student (`requestJoinGroupFromInvite`) |
| 203 | `src/services/silaData.ts:14931` | `getDocsFromServer` | `users` | Full collection (`getDocsFromServer`) | **NO** (reads ALL users) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 204 | `src/services/silaData.ts:14940` | `getDocsFromServer` | `user_activity_logs` | `limit(500)` (`getDocsFromServer`) | Yes (`limit(500)`) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 205 | `src/services/silaData.ts:14941` | `getDocsFromServer` | `listings` | Full collection (`getDocsFromServer`) | **NO** (reads ALL listings) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 206 | `src/services/silaData.ts:14942` | `getDocsFromServer` | `subscriptions` | Full collection (`getDocsFromServer`) | **NO** (reads ALL subscriptions) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 207 | `src/services/silaData.ts:14943` | `getDocsFromServer` | `classes_enrollments` | Full collection (`getDocsFromServer`) | **NO** (reads ALL enrollments) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 208 | `src/services/silaData.ts:14944` | `getDocsFromServer` | `chats` | Full collection (`getDocsFromServer`) | **NO** (reads ALL chats) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 209 | `src/services/silaData.ts:15036` | `getDoc` | `usernames/{normUname}` | doc("usernames", normUname) (loop over users) | **NO** (N×1 read per user) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 210 | `src/services/silaData.ts:15037` | `getDoc` | `users/{uid}/private/info` | doc("users", uid, "private", "info") (loop over users) | **NO** (N×1 read per user) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |
| 211 | `src/services/silaData.ts:15090` | `getDocsFromServer` | `users` | Full collection (`getDocsFromServer` re-read) | **NO** (reads ALL users again) | N/A (one-time) | Super Admin (`adminSyncAndAuditUsers`) |

### 2.1 `queryDocsSafe` Callers Expanded (`src/services/googleDriveBackup.ts:299`)

`googleDriveBackup.ts:299` executes `getDocs(q)` on behalf of **24 backup queries** across two functions:

- **`buildUserBackupSnapshot(uid)` (Personal Google Drive Backup — Verified User, lines 367–438, 19 queries)**:
  - **Unbounded (7)**: `users/{uid}/children` (`where parent_id == uid`), `subscriptions` (`user_id == uid`), `verified_payments` (`user_id == uid`), `listings` (`creator_id == uid`), `chats` ×2 (`student_id == uid`, `provider_id == uid`), `classes_enrollments` ×2 (`student_id == uid`, `provider_id == uid`), `course_groups` ×2 (`provider_id == uid`, `member_ids array-contains uid`), `meeting_rooms` ×2 (`sender_id == uid`, `recipient_ids array-contains uid`), `reviews` ×2 (`student_id == uid`, `provider_id == uid`), `marketplace_ratings` ×2 (`rater_id == uid`, `provider_id == uid`) — *(16 user-scoped queries above have no `limit()`)*.
  - **Bounded (3)**: `notifications` (`where recipient_id == uid, limit(200)`), `user_activity_logs` (`where user_id == uid, limit(200)`), `chats/{chatId}/messages` (`orderBy created_at asc, limit(500)` in N-chat loop).
- **`buildPlatformBackupSnapshot` (Super Admin Platform Backup, lines 543–550, 5 queries)**:
  - `verified_payments` (`limit(2000)`), `course_groups` (`limit(1000)`), `meeting_rooms` (`limit(1000)`), `notifications` (`limit(2000)`), `user_activity_logs` (`orderBy created_at desc, limit(2000)`).

---

## 3. Concurrent `onSnapshot` Listeners Per Role

Calculated by tracing actual React mount conditions in `src/contexts/AuthContext.tsx`, `src/App.tsx`, `src/components/ClassroomView.tsx`, `src/components/WorkspaceView.tsx`, `src/components/MyPageView.tsx`, and `src/components/AdminDashboardView.tsx`.

| Role | Always-On Base Listeners (`AuthContext` + `App.tsx`) | Extra on `Workspace` (`chats` open) | Extra on `Classroom` (`N` enr / `M` groups) | Typical Active Concurrent Listeners |
| --- | ---: | ---: | ---: | --- |
| **Guest** (unauthenticated) | **8** (`5` `platform_settings` + `listings` + `reviews` + `marketplace_ratings`) | N/A | N/A | **8** (+1 per expanded `ListingCommentsPanel`) |
| **Student** | **35** = `5` Auth + `8` Public + `19` Auth-Common (incl. 2 `student_evaluations` teacher queries!) + `3` Student-only | **+3** (`chats/{id}` optional + `messages` + `subscriptions`) | **+5 + N + M** (`ParentLinkCodeGeneratorCard` ×3, `AcademyAssignedTeacherPanel` ×2 even for students!, `StudentLessonFollowupPanel` ×`N`, `GroupLeaderboardWidget` ×`M`, `CourseGroupChatDrawer` +1) | **38–46** (at `N=2, M=1`) |
| **Parent** | **32** = `5` Auth + `8` Public + `19` Auth-Common (still runs teacher eval & provider queries!) | **+3** | **+2 + K** (`AcademyAssignedTeacherPanel` ×2 + `ParentStudentMonitorPanel` `K` child enrollments) | **34–40** (at `K=2`) |
| **Instructor** | **32** = `5` Auth + `8` Public + `19` Auth-Common | **+3** | **+2 + 2N + 2A + M** (`TeacherClassroomDashboard` `2×N` per enrollment + `AcademyAssignedTeacherPanel` `2 + 2×A` + `GroupLeaderboardWidget` ×`M`) | **54–75+** (at `N=10, M=2`) |
| **Academy** | **35** = `5` Auth + `8` Public + `19` Auth-Common + `3` Academy-only | **+3** | **+2 + 3N + M** (duplicate `subscribeAcademyTeachers` ×2 + `AcademyClassroomDashboard` `3×N` per enrollment + `GroupLeaderboardWidget` ×`M`) | **97–190+** (at `N=20..50`) |
| **Super Admin** | **29** = `5` Auth + `5` Settings + `3` Unfiltered Catalog + `1` OwnListings + `2` All Chats/Enr + `4` Groups + `2` Evals + `2` Rooms + `1` Notif + `4` Admin Global | **+3** | **+2 + 2N + M** | **32+** (with `AdminDashboardView` adding +3 duplicate `soft_delete_defaults` listeners across tabs) |

> **Hidden Role-Agnostic Listeners Discovered**:
> 1. `src/App.tsx:1649` (`subscribeTeacherStudentEvaluations`) attaches **2 listeners** on `student_evaluations` (`teacher_uid`, `original_teacher_uid`) for **every verified user**, including students and parents.
> 2. `src/components/AcademyAssignedTeacherPanel.tsx:216` mounts inside `ClassroomView` for **all non-academy roles** and attaches **2 listeners** on `academy_teachers` (`teacher_uid`, `invited_uid`) even for students and parents.
> 3. `src/App.tsx:1327–1606` attaches all 11 role-variant queries (`provider_id`, `assigned_teacher_uid`, `substitute_teacher_uid`, `linked_parent_ids`, `member_ids`) unconditionally for every non-admin user regardless of role.
> 4. When `profile.role === 'academy'` visits `ClassroomView`, **both** `ClassroomView.tsx:395` and `AcademyClassroomDashboard.tsx:392` subscribe to `subscribeAcademyTeachers(profile.uid)` simultaneously.

---

## 4. Estimated Reads Per Session & Firestore Cost (1k / 10k / 100k DAU)

### 4.1 Explicit Modeling Assumptions (Unverified Production Sizes)

Exact production collection document counts are not observable from client source code alone. To avoid hiding non-linear scaling behind a single static number, estimates are modeled under two transparent scenarios:

- **Firestore Billing Rules Applied**:
  - Baseline rate: **$0.06 per 100,000 document reads** (`$0.0000006 / read`) after **50,000 free reads/day** (Standard US multi-region baseline; note `firebase-applet-config.json` targets named DB `ai-studio-sila8-...`, where Enterprise Edition / regional pricing may be ~1.0–1.3× baseline; writes, deletes, storage, indexes, and egress are excluded).
  - Firestore charges **minimum 1 read** per executed `getDocs` or initial `onSnapshot` query even when **0 documents** match.
  - `persistentLocalCache` (`src/lib/firebase.ts:26`) avoids re-reading unchanged docs across warm tab reloads on the same browser, so per-DAU daily totals assume **1 cold/fresh boot + 0.5 warm session/day** (with live snapshot deltas and uncached `getDocs` calls like `fetchDirectoryProviders`).
- **Scenario A (Fixed Small/Moderate Catalog Baseline)**:
  - `listings (active)` = 400 | `reviews` = 800 | `marketplace_ratings` = 1,000 | Directory providers (`users where role in [instructor, academy]`) = 250 | `platform_settings` = 5.
- **Scenario B (Scaling Catalog with User Base)**:
  - **1k DAU**: same as Scenario A (2,455 catalog+provider docs).
  - **10k DAU**: `listings` = 1,500 | `reviews` = 6,000 | `marketplace_ratings` = 8,000 | Directory providers = 1,200 (16,700 catalog+provider docs).
  - **100k DAU**: `listings` = 5,000 | `reviews` = 30,000 | `marketplace_ratings` = 45,000 | Directory providers = 5,000 (85,000 catalog+provider docs).

### 4.2 Estimated Reads Per Session & Per DAU (Scenario A Baseline)

| Role (DAU Mix) | Boot & Always-On Reads | Active Screen Navigation (`Workspace` / `Classroom` / `MyPage` / Comments) | Real-Time Snapshot Deltas (per session) | Cold Session Reads | Cache-Amortized Daily Reads / DAU (1.5 sessions/day) |
| --- | ---: | ---: | ---: | ---: | ---: |
| **Guest** *(if browsing unauthenticated)* | 2,206 | ~8 (1 comment thread) | ~110 | **~2,324** | ~2,600 |
| **Student** (70% of DAU) | 2,237 | ~360 (`fetchDirectoryProviders` 250 + 60 chat msgs + 20 logs + 15 points + comments/empty queries) | ~103 | **~2,700** | **~3,400** |
| **Parent** (10% of DAU) | 2,233 | ~307 (`fetchDirectoryProviders` 250 + child logs + Workspace) | ~80 | **~2,620** | **~3,200** |
| **Instructor** (15% of DAU) | 2,253 | ~762 (`fetchDirectoryProviders` ×2 = 500 + 150 chat msgs + `8×(10+1)` logs/dossiers + points) | ~150 | **~3,165** | **~4,000** |
| **Academy** (5% of DAU) | 2,303 | ~1,050 (`fetchDirectoryProviders` ×2 = 500 + 250 chat msgs + `20×(10+2)` logs/dossiers + teachers/points) | ~200 | **~3,553** | **~4,600** |
| **Super Admin** *(fixed ops team)* | Full DB (`users` + `listings` + `reviews` + `ratings` + `chats` + `enrollments` + `subs` + 400 logs) | `adminFetchAllUsersPrivateInfoMap` (`N_users` `getDoc`s) + `adminInspectUserByUid` (12 queries) | High | **10,000 – 250,000+** | Ops-dependent |
| **Weighted Avg (Logged-In DAU)** | — | — | — | **~2,800** | **3,530 reads / DAU / day** |

### 4.3 Projected Daily & Monthly Read Cost (1k / 10k / 100k DAU)

#### Scenario A — Fixed Moderate Catalog (3,530 weighted reads / DAU / day)

| Scale | Daily Total Reads | Billable Daily Reads *(after 50k free)* | Estimated Daily Cost | Estimated Monthly Cost *(30 days)* |
| ---: | ---: | ---: | ---: | ---: |
| **1,000 DAU** | 3,530,000 | 3,480,000 | **$2.09 / day** | **$62.64 / mo** |
| **10,000 DAU** | 35,300,000 | 35,250,000 | **$21.15 / day** | **$634.50 / mo** |
| **100,000 DAU** | 353,000,000 | 352,950,000 | **$211.77 / day** | **$6,353.10 / mo** |

#### Scenario B — Realistic Catalog Growth (`O(DAU × N_catalog)`)

Because `App.tsx` listeners on `listings`, `reviews`, and `marketplace_ratings` plus `fetchDirectoryProviders` scale with total documents in the database:

| Scale | Catalog + Provider Docs Read/Session | Est. Weighted Reads / DAU / Day | Daily Total Reads | Estimated Daily Cost | Estimated Monthly Cost *(30 days)* |
| ---: | ---: | ---: | ---: | ---: | ---: |
| **1,000 DAU** | 2,455 | 3,530 | 3,530,000 | **$2.09 / day** | **$62.64 / mo** |
| **10,000 DAU** | 16,700 | ~22,000 | 220,000,000 | **$131.97 / day** | **$3,959.10 / mo** |
| **100,000 DAU** | 85,000 | ~110,000 | 11,000,000,000 | **$6,599.97 / day** | **$197,999.10 / mo** |

> At 100k DAU with an organic marketplace of 5k listings, 30k reviews, 45k ratings, and 5k providers, **unbounded collection listeners alone drive ~$198k/month** in Firestore read charges—and any browser reload burst risks client memory exhaustion and Firestore read-quota throttling.

---

## 5. Top 5 Read Sources (Ranked by DAU Scale Impact)

1. **Global Unbounded Marketplace `onSnapshot` Listeners on App Boot (`src/App.tsx:972, 994, 1032`)**
   - **What**: Subscribes to *all* active `listings`, *all* `reviews`, and *all* `marketplace_ratings` on initial app load for **every visitor (including guests)** with zero `limit()`, zero pagination, and no server-side aggregation.
   - **Impact**: **~75–85% of all reads at scale** (`O(DAU × total_marketplace_docs)`). Every newly added listing, review, or rating multiplies reads across *all* concurrent users globally.

2. **Unbounded `fetchDirectoryProviders()` & Non-Admin `isUsernameTaken()` Provider Scans (`src/services/silaData.ts:6935, 5024`; `MyPageView.tsx:218`; `ClassroomView.tsx:372`)**
   - **What**: `fetchDirectoryProviders()` calls `getDocs(query(collection(db, 'users'), where('role', 'in', ['instructor', 'academy'])))` with **no `limit()`** and **no caching**, firing on every mount of `MyPageView` and `ClassroomView`. Meanwhile `isUsernameTaken()` (`silaData.ts:5024`) runs the exact same full-provider `getDocs` scan for any non-admin checking username availability.
   - **Impact**: `O(DAU × total_providers)` repeated on every tab switch into Classroom or MyPage.

3. **Unbounded Private Chat Message History Listener (`src/components/WorkspaceView.tsx:612`)**
   - **What**: `onSnapshot(query(collection(db, 'chats', activeChatId, 'messages'), orderBy('created_at', 'asc')))` has **no `limit()` / `limitToLast()`** (unlike group chats at `silaData.ts:13635`, which uses `limitToLast(50)`).
   - **Impact**: Re-reads the entire lifetime message history of a chat thread every time a user opens or switches chats in `WorkspaceView`. Active long-running student–teacher threads (hundreds/thousands of messages) cause rapidly compounding read costs.

4. **32–35 Always-On Unbounded Per-User & Boot Listeners (`src/App.tsx:653–1837`, `src/contexts/AuthContext.tsx:567–723`, `src/lib/firebase.ts:47`, `src/components/AcademyAssignedTeacherPanel.tsx:216`)**
   - **What**: Opening the app initializes: `testConnection` (`getDocFromServer`), 5 `platform_settings` doc listeners, 5 `AuthContext` doc listeners, 19 `App.tsx` role-fanout listeners (regardless of user role, incl. 2 `student_evaluations` teacher queries and 5 `classes_enrollments` queries), plus 2 `academy_teachers` listeners in `ClassroomView` even for students/parents, and unbounded `notifications` (`is_read == false`).
   - **Impact**: Guaranteed baseline of **32–35+ listener initializations per cold session**, billing at least 1 read per empty query plus unbounded historical docs on `chats`, `classes_enrollments`, `course_groups`, `meeting_rooms`, and `notifications`.

5. **N+1 Per-Enrollment Subcollection Listeners & Unbounded Admin/Chunked Scans**
   - **N+1 Classroom Listeners**: `AcademyClassroomDashboard.tsx:446–461` opens **3 listeners per enrollment** (`lesson_logs` unbounded, `teacher_dossier/private`, `teacher_dossier/teacher_notes`); `TeacherClassroomDashboard.tsx:175–186` and `AcademyAssignedTeacherPanel.tsx:253–265` open **2 listeners per enrollment**; `ParentStudentMonitorPanel.tsx:123` and `StudentLessonFollowupPanel.tsx:96` open **1 unbounded `lesson_logs` listener per enrollment**. An academy with 50 students opens **150+ concurrent listeners** on Classroom mount.
   - **Unbounded Admin Scans & Chunked Storage Reads**: `App.tsx:2257, 2304` and `1294, 1308` stream full `users`, `subscriptions`, `chats`, `classes_enrollments`; `silaData.ts:9276` runs N `getDoc`s across all users; `silaData.ts:14931–15090` runs uncached full-collection `getDocsFromServer` across 6 collections + `2×N_users` `getDoc`s; `storageUpload.ts:803, 822` fetches `1 + chunk_count` docs per Firestore-chunked attachment.

---

## 6. Dev-Only Read Counter Implementation

Added a transparent, zero-logic-change read counter wrapper in `src/lib/firestoreReadAudit.ts` and routed all Firestore read imports (`onSnapshot`, `getDocs`, `getDocsFromServer`, `getDoc`, `getDocFromServer`, `runTransaction`) across the 8 files listed in Section 1 through it:

- **Production Safety**: When `import.meta.env.DEV` is `false` (all production/Capacitor/build outputs), exports delegate directly to `firebase/firestore` with zero wrapper overhead and zero behavioral change.
- **Screen Attribution**: `src/App.tsx` updates `setReadAuditScreen(activeSection)` (`boot`, `marketplace`, `mypage`, `workspace`, `classroom`, `settings`, `admin`).
- **Billing-Aware Accounting**: Tracks `serverReads`, `cacheReads` (`snap.metadata.fromCache`), `docsReturned`, `listenersOpened`, and `calls` per screen, per normalized collection pattern (`chats/*/messages`), and per call site. Distinguishes initial `onSnapshot` load (`Math.max(1, snap.size)`) from incremental snapshot updates (`docChanges` `added`/`modified`).
- **No UI Telemetry**: Logs summaries to `console.info` / `console.table` in dev mode and exposes `window.__SILA_READ_AUDIT__` (`getReport()`, `printSummary()`, `reset()`) without rendering any UI elements.

---

## 7. Verification Status & What Could Not Be Verified

| Check | Status | Details / Limitation |
| --- | --- | --- |
| Static codebase scan across `src/` | **Verified** | Every read call site (211 direct + 24 `queryDocsSafe`) extracted and cross-checked against source files. |
| TypeScript check & Vite production build | **Verified** | See final `npm run lint` (`tsc --noEmit`) and `npm run build` run after edits. |
| Git branch creation before Phase 1 | **Could NOT verify / Blocked** | Workspace `/app/applet` has no `.git` directory (`git status` failed with exit code 128). No feature branch could be created. |
| Firebase Emulator runtime read-counter test | **Could NOT verify** | No live Firebase Emulator / authenticated test suite run was executed against the running UI in this environment; emulator rules tests and live browser session read-count capture remain unverified until executed locally with emulators running. |
| Actual production document counts | **Could NOT verify** | Production Firestore database (`ai-studio-sila8-...`) was not queried; DAU cost figures in Section 4 are explicit scenario projections. |
