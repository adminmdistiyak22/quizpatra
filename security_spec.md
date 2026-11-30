# QuizPatra Security Specification (Phase 0)

## 1. Data Invariants
1. **Admin Authority:** Only verified users matching `adminmdistiyak22@gmail.com` (`email_verified == true`) or listed in `/admins/{uid}` have admin privileges.
2. **No Self-Upgrades:** A user creating `/users/{uid}` must have `planId == 'free'` and `planExpiryMs == 0`. Updates by the user can only change `displayName`, `photoURL`, `phone`, `channelName`, `role`, `profileCompleted`, and `lastLoginAt`; `planId`, `planExpiryMs`, `uid`, `email`, and `createdAt` are immutable to non-admins.
3. **PII Isolation:** `/users/{uid}` is readable (`get`) only by `isOwner(uid)` or `isAdmin()`. Listing `/users` is strictly restricted to `isAdmin()`.
4. **Owner-Bound Subcollections:** `/users/{uid}/quizzes/{quizId}` is strictly readable and writable only by `isOwner(uid)` with matching `ownerId == request.auth.uid`.
5. **Payment Verification Integrity:** Users can create `/paymentRequests/{requestId}` only with `status == 'pending'` and `userId == request.auth.uid`. Only `isAdmin()` can transition `pending` -> `approved` or `rejected` (terminal state lock).
6. **Public Config & Pages:** `/appConfig/public` is readable publicly without PII; writable only by `isAdmin()`. `/pages/{pageId}` is readable/listable publicly only when `visible == true`, and full CRUD is restricted to `isAdmin()`.
7. **Support Tickets:** Users can create `/supportTickets/{ticketId}` only with `status == 'open'` and `userId == request.auth.uid`; only owner or admin can read/list; only admin can update/delete.
8. **Strict Counters:** `/dailyStats/{dateKey}` only accepts strictly formatted `YYYY-MM-DD` keys and +1 integer increments on `visits`, `exports`, or `shares` by verified users (readable only by `isAdmin()`).
9. **Admin Credential Isolation:** `/adminSecrets/credentials` stores only salted PBKDF2-SHA256 hashes (never plaintext), cannot be listed or deleted, and is strictly readable/writable only by verified `isAdmin()` (`adminmdistiyak22@gmail.com`).

## 2. Dirty Dozen Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Upgrade on Signup:** `POST /users/u1` with `{ uid: 'u1', planId: '1year', planExpiryMs: 9999999999999, ... }` -> Denied.
2. **Self-Upgrade on Update:** `PATCH /users/u1` by `u1` modifying `planId: '1month'` -> Denied.
3. **Ghost Field Injection on User:** `POST /users/u1` with extra field `isAdmin: true` -> Denied (`hasOnly`).
4. **Cross-User PII Read:** `GET /users/u2` by `u1` -> Denied.
5. **Unauthenticated/Non-Admin User List Scrape:** `LIST /users` by `u1` -> Denied.
6. **Email Spoofing Attack:** Request with `token.email == 'adminmdistiyak22@gmail.com'` and `token.email_verified == false` writing `/appConfig/public` -> Denied.
7. **Payment Status Shortcut:** `POST /paymentRequests/p1` by `u1` with `status: 'approved'` -> Denied.
8. **Cross-User Payment Spoof:** `POST /paymentRequests/p1` by `u1` with `userId: 'u2'` -> Denied.
9. **Terminal State Tampering:** `PATCH /paymentRequests/p1` when `status == 'approved'` -> Denied.
10. **Oversized ID Poisoning:** `POST /users/u1/quizzes/<200-char-id>` -> Denied (`isValidId`).
11. **Hidden Page Leak:** `GET /pages/draftPage` where `visible == false` by non-admin -> Denied.
12. **Counter Tampering:** `PATCH /dailyStats/2026-11-26` incrementing `visits` by `+1000` -> Denied.
13. **Admin Secret Probe:** `GET /adminSecrets/credentials` or `LIST /adminSecrets` by non-admin `u1` -> Denied.

