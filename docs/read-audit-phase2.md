# Sila edu — Firestore Bounded Reads Comparison & Verification Report (Phase 2)

Branch: `phase-2-bounded-reads` (branched from baseline commit `6775514`)
Baseline reference: [`docs/read-audit.md`](./read-audit.md) (Phase 1 audit)

---

## 1. Summary of Changes by Step

| Step | Commit | Scope Completed |
| --- | --- | --- |
| **Baseline** | `6775514` | Committed baseline imported repository on `master` and created branch `phase-2-bounded-reads`. |
| **Step A** | `3da3835` | Added `src/lib/listenerGating.ts` (`getAppRealtimeListenerPlan`, `countPersistentListeners`). Gated all `App.tsx`, `AuthContext.tsx`, `SettingsView.tsx`, `GroupLeaderboardWidget.tsx`, `WorkspaceView.tsx`, `AcademyAssignedTeacherPanel.tsx`, and `ClassroomView.tsx` listeners by verified `profile.role` and `activeSection`. Converted 4 `AuthContext.tsx` secondary listeners and 5 non-admin `platform_settings/*` listeners to one-time `getDoc` calls, and converted non-classroom feedback/evaluations/monthly-points listeners to one-time `getDocs` helpers. |
| **Step B** | `377e913` | Bounded the 3 global marketplace listeners in `src/App.tsx` (`listings`, `reviews`, `marketplace_ratings`) to `orderBy('created_at', 'desc'), limit(20)`. Added cursor pagination (`fetchListingsPage`, `fetchReviewsPage`, `fetchMarketplaceRatingsPage` using `startAfter` + `"Load more"` UI controls in `MarketplaceView.tsx`, `ProviderProfileModal.tsx`, and `AdminDashboardView.tsx`). Added `firestore.indexes.json` composite indexes and `rating_avg`/`rating_count` transaction aggregates in `src/lib/ratings.ts` & `src/services/silaData.ts` with backward-compatible fallback for legacy documents. |
| **Step C** | `768301c` | Replaced unbounded `fetchDirectoryProviders()` with `fetchDirectoryProvidersPage()` (`limit(20)` + `orderBy('created_at', 'desc')` + `startAfter` + 90s first-page TTL cache + `[role ASC, created_at DESC]` index in `firestore.indexes.json`), loaded lazily only when recipient/picker UI is opened in `MyPageView.tsx` and `ClassroomView.tsx`. Removed the non-admin `users` provider scan from `isUsernameTaken()`, leaving exact `getDoc(doc(db, 'usernames', username))` for non-admin callers and preserving the admin lookup path (`limit(5)`). |
| **Step D** | `6c62902` | Eliminated Classroom N+1 per-enrollment listeners across `AcademyClassroomDashboard.tsx`, `TeacherClassroomDashboard.tsx`, `AcademyAssignedTeacherPanel.tsx`, `ParentStudentMonitorPanel.tsx`, and `StudentLessonFollowupPanel.tsx` (single `activeSelectedEnrollmentId`/`activeFocusedEnrollmentId`/expanded card or on-demand `getDocs`/`getDoc`). Eliminated duplicate `subscribeAcademyTeachers` in `AcademyClassroomDashboard.tsx`, duplicate `subscribeStudentLinkedParents` in `ParentLinkCodeGeneratorCard.tsx`, and converted `parent_student_link_codes` listeners to one-time `getDocs` fetches. |

---

## 2. Concurrent Persistent Listeners: Before vs After

Measured by exact `useEffect` mount conditions in `AuthContext.tsx`, `App.tsx`, `ClassroomView.tsx`, `WorkspaceView.tsx`, and classroom panels (verified by `src/lib/phase2BoundedReads.test.ts`):

| Role | Screen | Phase 1 Baseline (`docs/read-audit.md`) | Phase 2 Active Listeners | Phase 2 Target | Result |
| --- | --- | ---: | ---: | ---: | --- |
| **Guest** | Home (`marketplace`) | **8** | **3** (`listings`, `reviews`, `marketplace_ratings`, each `limit(20)`) | — | **-62.5%** |
| **Student** | Home (`marketplace`) | **35** | **7** (`users/{uid}`, `listings`, `reviews`, `marketplace_ratings`, `chats:student`, `enrollments:student`, `notifications`) | ≤ 12 | **-80.0%** |
| **Student** | Classroom (`N=2, M=1`) | **41–46** (`35 + 5 + N + M`) | **10 base + max 1 expanded `lesson_logs` = 11** | ≤ 12 | **PASS (11 ≤ 12)** |
| **Parent** | Home (`marketplace`) | **32** | **7** | ≤ 14 | **-78.1%** |
| **Parent** | Classroom (`K=2`) | **36–40** (`32 + 2 + K`) | **8 base + max 1 focused `lesson_logs` = 9** | ≤ 14 | **PASS (9 ≤ 14)** |
| **Instructor** | Home (`marketplace`) | **32** | **8** | ≤ 14 | **-75.0%** |
| **Instructor** | Classroom (`N=10, M=2`) | **54–75+** (`32 + 2 + 2N + 2A + M`) | **12 base + max 1 selected `lesson_logs` + 0 (`AcademyAssignedTeacherPanel`) = 13** | ≤ 14 | **PASS (13 ≤ 14)** |
| **Academy** | Home (`marketplace`) | **35** | **8** | ≤ 14 | **-77.1%** |
| **Academy** | Classroom (`N=20..50, M=2`) | **97–190+** (`35 + 2 + 3N + M`) | **11 base + max 2 selected (`lesson_logs` + `dossier`) + 0 duplicate `academyTeachers` = 13** | ≤ 14 | **PASS (13 ≤ 14)** |
| **Super Admin** | Global / Admin | **29+** | **27** (preserves full admin views + 5 `platform_settings/*` listeners) | Uncapped | Preserved |

---

## 3. Dev Read-Audit Comparison Per Screen (Scenario A)

Scenario A baseline parameters from `docs/read-audit.md` §4.1–4.2 (`listings=400`, `reviews=800`, `marketplace_ratings=1,000`, `providers=250`, `platform_settings=5`, cold session, simulated via `createReadAuditRegistry` in `src/lib/phase2BoundedReads.test.ts` since Firebase Emulator could not start without JVM):

### 3.1 Home Screen (`boot` + `marketplace`) Cold Session Server Reads

| Role | Phase 1 Baseline Reads | Phase 2 Bounded Reads | Reduction | Requirement (≥ 80%) |
| --- | ---: | ---: | ---: | --- |
| **Guest** | 2,206 | **66** (`1` conn + `5` settings + `20` listings + `20` reviews + `20` ratings) | **-97.0%** | **PASS** |
| **Student** | 2,237 | **76** (`6` boot + `5` auth/subdocs + `60` catalog + `2` chats + `2` enr + `2` notif − `1` reused) | **-96.6%** | **PASS** |
| **Parent** | 2,233 | **76** | **-96.6%** | **PASS** |
| **Instructor** | 2,253 | **80** | **-96.4%** | **PASS** |
| **Academy** | 2,303 | **80** | **-96.5%** | **PASS** |

### 3.2 Other Screens Cold Incremental Reads (Scenario A)

| Screen | Phase 1 Baseline Reads | Phase 2 Reads | What Changed |
| --- | --- | --- | --- |
| **MyPage** (`mypage`) | **250+** per mount (`fetchDirectoryProviders` unbounded scan of all providers; `isUsernameTaken` full scan on edit) | **0** on view mount; **20** first page only when opening Invite/Directory picker (cached 90s); **1** `getDoc('usernames/{u}')` on username check | Lazy picker load + `limit(20)` + TTL cache + atomic `usernames/{u}` lookup (Steps A, C) |
| **Workspace** (`workspace`, `chats` tab) | **60–250+** chat msgs + all role-agnostic listeners | Unchanged chat messages (`Phase 6` out of scope); `ParentLinkCodeGeneratorCard` drops from **3 listeners** to **0** (`linkedParents` prop) | Removed duplicate link-code/parent listeners (Steps A, D); chat listeners untouched |
| **Classroom** (`classroom`) | **250** eager `fetchDirectoryProviders` + `50–250+` N+1 enrollment logs/dossiers/notes + duplicate `academyTeachers` + `ParentLinkCodeGeneratorCard` ×3 | **0** `fetchDirectoryProviders` until form/modal opens (then **limit(20)**); max **1–2** listeners for selected/expanded enrollment only + on-demand `getDoc` notes/dossiers; **0** duplicate `academyTeachers` / `studentLinkedParents` | Lazy picker (`limit(20)`), role/screen gating, and N+1 elimination (Steps A, C, D) |
| **Settings** (`settings`) | Secondary auth profile listeners stay active across session | **0** new listeners on mount (`refreshPrivateInfo` on credential save; role-gated classroom listeners never run on Settings) | `users/{uid}/private/info` uses one-time `getDoc` + `refreshPrivateInfo()` (Step A) |
| **Admin** (`admin`) | Global admin listeners + unbounded reviews/ratings display | Preserves admin management capabilities with `"Load more"` pagination controls on listings/reviews/ratings | Paginated browsing + preserved admin controls (Step B) |

---

## 4. Verification Status & Explicit Limitations

### Verified
- `src/lib/phase2BoundedReads.test.ts` (`npx tsx --test`): proves role/screen listener gating, caps (Student ≤ 12, Parent/Instructor/Academy ≤ 14), query limits (`limit(20)`), composite index declarations, non-admin `isUsernameTaken` single-doc lookup, Classroom N+1 elimination, unmount cleanup, rating aggregate deltas + legacy fallback, and ≥ 80% Home read reduction.
- `npx tsc --noEmit` (`npm run lint`) and `npm run build` (`vite build`): exit code `0`.

### Could NOT Be Verified (Explicit)
1. **Firebase Emulator Execution**: `firebase emulators:start --only firestore,auth --project sila-38c44` failed in this environment with `Error: Could not spawn java -version` (no Java runtime / JVM installed in container). Live emulator rule/index execution and live browser-session read-counter capture remain unverified locally.
2. **Production Collection Sizes & Real-Device Behavior**: Actual production Firestore document counts in named database `ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d` and real mobile/Android runtime network behavior were not measured directly.
3. **Server-Side Rating Aggregate Enforcement (Phase 7 Out of Scope)**: Per Phase 2 rules, `firestore.rules` was not modified. Currently `firestore.rules` limits writes on `users/{uid}` and `listings/{id}` to owners/admins, so `syncTargetRatingAggregateTransaction` performs best-effort `try/catch` updates from clients; full cross-user aggregate consistency requires updating `firestore.rules` or deploying a Cloud Function in Phase 7. Existing rating calculations remain active as a fallback for unmigrated/legacy documents.
4. **Pre-Existing Clock-Sensitive Test Note**: Baseline `src/lib/renderSafety.test.ts:349` (failing assertion at line `359`) fails when system clock (`2026-12-04`) is past its hardcoded `2026-11-26` expiry test fixture (`future` timestamp is treated as expired against `Date.now()`). Untouched per Phase 2 scope.
