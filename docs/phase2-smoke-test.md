# Phase 2 Verification & Role Smoke-Test Checklist (`phase-2-bounded-reads`)

> **Database & Project Target**
> - Firebase Project: `sila-38c44`
> - Firestore Database ID: `ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d`

---

## 1. Automated Verification Summary (Completed in Code & Emulator)

| Area | Automated Check | Status |
|---|---|---|
| **Server-side Marketplace Filters & Sort** | `src/lib/marketplaceQuery.test.ts` proves `typeFilter`, `sectorFilter`, normalized `languageFilter`, `top_rated`, `highest_avg`, `most_rated`, and dual-phase `rated -> newest` fallback return items beyond the 20 newest listings on page 1. | Verified in unit tests & Firestore emulator |
| **Composite Indexes (`firestore.indexes.json`)** | All 29 indexes in `firestore.indexes.json` executed via client SDK `query()` + `getDocs()` in `firestore.rules.test.ts` on local Firestore Emulator (`openjdk-21-jre-headless`). | Verified on Firestore emulator |
| **Security Rules & Aggregate Immutability** | All 40 `dirtyDozenPayloads`, non-owner & owner `rating_avg`/`rating_count` write blocks, non-active listing list blocks, and public reads executed in `firestore.rules.test.ts` (`@firebase/rules-unit-testing`). | Verified on Firestore emulator |
| **Client Read-Only Rating Aggregates** | `silaData.ts` contains zero client transactions modifying `rating_avg`/`rating_count`; legacy `computeListingRatingMap`/`computeProviderRatingMap` fallbacks remain intact. | Verified in code & unit tests |
| **Rating Aggregate Cloud Functions & Backfill** | `functions/src/index.ts`, `functions/src/ratingAggregates.ts`, and `scripts/backfill-rating-aggregates.ts` verified with `functions/src/ratingAggregates.test.ts`. | Verified in unit tests (not deployed) |
| **Platform Settings Freshness & TTL Cache** | `src/lib/platformSettingsRefresh.ts` tested with mock timers for 5-minute refresh, `visibilitychange`/`focus`/native resume, 60s TTL dedupe, and last-good preservation on error (`src/lib/platformSettingsRefresh.test.ts`). | Verified in unit tests |
| **Listener Caps, Read Reduction & Unsubscribe** | `src/lib/phase2BoundedReads.test.ts` verifies role/screen listener budgets and clean unsubscribe. | Verified in unit tests |
| **Clock-Sensitive Safety Tests** | `src/lib/renderSafety.test.ts` uses `t.mock.timers.enable({ apis: ['Date'] })`. | Verified in unit tests |

---

## 2. Deployment & Backfill Commands (Do Not Run Automatically)

### A. Deploy Firestore Composite Indexes
Before running `firebase deploy`, ensure `firebase.json` targets the named database (`"database": "ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d"` inside `"firestore"` when deploying to production):

```bash
# Deploy all 29 composite indexes in firestore.indexes.json
firebase deploy --only firestore:indexes --project sila-38c44
```

### B. Build & Deploy Rating Aggregate Cloud Functions
```bash
cd functions
npm install
npm test
npm run build
cd ..
firebase deploy --only functions --project sila-38c44
```

### C. Run One-Time Rating Aggregates Backfill (Admin SDK + ADC)
Run `--dry-run` first, inspect counts, then run without `--dry-run`:

```bash
gcloud auth application-default login
npx tsx scripts/backfill-rating-aggregates.ts --dry-run --project=sila-38c44 --database=ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d
npx tsx scripts/backfill-rating-aggregates.ts --project=sila-38c44 --database=ai-studio-sila8-a2fd282a-9c75-470b-ad94-ffc457c8538d
```

---

## 3. Manual Smoke-Test Checklist by Role (Requires Human Verification Against Live Environment)

> Note: Automated unit tests and local emulator runs do not substitute for interactive UI/network testing against the production/staging Firebase database, Cloud Functions deployment, and Android Capacitor WebView. Complete every box below before merging `phase-2-bounded-reads`.

### Role 1: Guest (Unauthenticated)
- [ ] **Marketplace Load-More & Server Filters/Sort**: Open Home (`/`). Verify first page loads <= 20 active listings (`limit(20)`). Switch sort between `Top Rated`, `Highest Avg`, `Most Rated`, and `Newest`; verify server re-queries return expected catalog items older than page 1. Filter by `Offers`, `Requests`, each `Sector`, and a rare `Teaching Language` (e.g., `French`); confirm matching older catalog items appear immediately.
- [ ] **Bounded Keyword Search**: Type a rare search keyword not present in the first 20 items. Verify the bounded-search notice appears and clicking `"Load more to search"` loads page 2+ and reveals the match.
- [ ] **Ratings Display & Provider Profile**: Open a listing card and click the provider's name to open `ProviderProfileModal`. Verify rating stars/average/count display correctly (`rating_avg`/`rating_count` or fallback map) and provider's active listings load cleanly (`fetchProviderActiveListings`).
- [ ] **Username Availability (Sign-Up Form)**: Open Auth Modal -> Sign Up. Enter a taken username and a free username; verify only a single `getDoc(usernames/{username})` check runs (no `users` scan in network/audit).
- [ ] **Platform Settings Freshness**: Keep tab open > 5 minutes or switch browser tabs after toggling a banner in Admin; confirm guest picks up refreshed settings on tab focus/5-minute tick without hard reload.
- [ ] **Auth-Gated Surfaces**: Confirm notification badge, unread chat count, enrollments, groups, and classroom tabs are hidden/inaccessible to guests.

### Role 2: Student (Verified Email)
- [ ] **Notification Badge**: Verify unread notification count renders on the navbar bell; mark a notification read and confirm the badge decrements cleanly.
- [ ] **Unread Chat Count & Workspace**: Send a message from an instructor/academy to this student. Verify navbar unread chat badge increments, open `Workspace -> Chats`, read the message, and confirm badge clears without duplicate `chats` listeners.
- [ ] **Enrollments List**: Navigate to `Classroom` (`Enrollments` tab). Confirm student's approved/pending enrollments render (`enrollmentsAsStudent`), without teacher/academy/parent listeners active.
- [ ] **Groups List**: Navigate to `Classroom -> Groups`. Join via an invite link/code (`?invite=GRP-...`) and confirm group renders via `courseGroupsAsMember` listener.
- [ ] **Classroom Screens & Lesson Follow-Up**: Expand an approved enrollment's `StudentLessonFollowupPanel`. Confirm lesson logs attach live ONLY when expanded and clean up on collapse or tab switch.
- [ ] **Marketplace Load-More & Search**: Confirm server-side filters (`Requests`/`Offers`, `Sector`, `Language`, `Top Rated`/`Newest`) and `"Load more"` work after sign-in.
- [ ] **Ratings Display & Submission**: On a completed/attended enrollment, submit/edit a star rating (`marketplace_ratings`) and verified review (`reviews`). Confirm client write succeeds (zero permission errors writing `rating_avg`), UI fallback shows your rating immediately, and Cloud Function updates `rating_avg`/`rating_count` (once Functions are deployed).

### Role 3: Parent (Verified Email)
- [ ] **Notification Badge & Unread Chat Count**: Verify bell badge and unread chat badge on Marketplace Home (`chatsAsStudent`), with `parentLinkedStudents` inactive until opening Classroom.
- [ ] **Linked Student Enrollments & Monitor**: Open `Classroom`, verify linked student(s) and their enrollments appear (`parentLinkedStudents`, `enrollmentsAsLinkedParent`). Expand `ParentStudentMonitorPanel` and confirm bounded/on-demand logs load without N+1 listener loops.
- [ ] **Groups List & Classroom Isolation**: Confirm teacher/academy admin panels, private `teacher_dossier` notes, and assigned-teacher views remain hidden/blocked.
- [ ] **Marketplace Load-More & Directory Lookup**: Test Marketplace `Requests` / `Offers` filters, `"Load more"`, and `ProviderProfileModal` provider ratings display.
- [ ] **Username Availability**: In Profile Settings, change username and confirm exact `usernames/{username}` availability validation works.

### Role 4: Instructor (Verified Email + Subscription/Credits)
- [ ] **Notification Badge & Unread Chat Count**: Confirm incoming booking/message alerts trigger notification & chat badges (`chatsAsProvider`).
- [ ] **Marketplace Listing Create + Load-More**: Create a new listing with specific `teaching_languages` (e.g., `French`). Confirm it persists normalized codes (`['fr']`), initial `rating_avg: 0` (via `initializeListingRatingDefaults` once deployed), and immediately matches the server-side language filter.
- [ ] **Enrollments & Groups Lists**: Switch to `Classroom`. Confirm student enrollments (`enrollmentsAsProvider` / `enrollmentsAsAssignedTeacher`) and groups (`courseGroupsAsProvider` / `courseGroupsAsAssignedTeacher`) render without exceeding the 14-listener budget.
- [ ] **Classroom Screens (Teacher Dashboard + Meeting Vault)**: Open `TeacherClassroomDashboard`, save a meeting link, record a lesson log/homework grade, and switch back to `Marketplace`; confirm classroom listeners unsubscribe cleanly.
- [ ] **Directory (Classroom Quick-Open)**: Open the Classroom directory picker (`isDirectoryPickerOpen`); verify `fetchDirectoryProvidersPage` lazy-loads page 1 (<= 20), reuses 90s TTL cache on reopen, and `"Load more"` fetches page 2+.
- [ ] **Ratings Display**: View own listings and public profile modal; confirm `rating_avg` / `rating_count` render accurately.

### Role 5: Academy (Verified Email + Subscription/Credits)
- [ ] **Notification Badge & Unread Chat Count**: Confirm academy chat messages (`chatsAsProvider`) and student enrollment/ticket alerts update badges accurately.
- [ ] **Directory & Team Invite (`MyPage -> Group Modal`)**: Open Create/Edit Course Group modal (`groupModalOpen`). Confirm directory picker lazy-loads (`fetchDirectoryProvidersPage`) and does NOT read directory docs before opening. Invite/add an assigned teacher (`academy_teachers`).
- [ ] **Enrollments, Groups & Academy Classroom Dashboard**: Open `Classroom`. Confirm `AcademyClassroomDashboard` shows all academy enrollments, `course_groups`, `academy_teachers` (shared without duplicate listener), silent quality feedback, and support tickets while staying <= 14 listeners.
- [ ] **Substitute & Assigned Teacher Flows**: Verify assigned teacher cannot tamper with package/financials and can open their assigned classrooms cleanly.
- [ ] **Marketplace Load-More & Username Availability**: Confirm Marketplace server filters/sort + Load More work cleanly and instructor/staff username search remains bounded.

### Role 6: Super Admin (`moftahm7174@gmail.com` Verified)
- [ ] **Admin Real-Time Mode (`platformSettingsLive = true`)**: Open `Admin` section. Toggle a flag in `Feature Flags` or edit `Remote Variables` / `App Release`; verify live admin listeners save and reflect immediately. Confirm a separate non-admin guest/student tab picks up the change within 5 minutes or on tab focus/resume.
- [ ] **Admin Bounded Pagination & Moderation**: Inspect `Admin` Listings (`isAdminListingsMode` uses `created_at desc` across all statuses including `paused`/`closed`/`moderated` with `"Load more"`), Users (`users` paginated), Reviews, and Ratings.
- [ ] **Username Availability (Admin Bypass)**: Confirm admin user-lookup username check remains bounded (`limit(5)`) and accurate.
- [ ] **Notification Badge, Unread Chats & Classroom/Directory**: Verify admin inbox/support chats, notification bell, directory listing, and rating displays across admin moderation cards.
