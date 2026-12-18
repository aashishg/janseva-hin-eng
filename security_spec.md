# Security Specification & Payload-First TDD

## 1. Data Invariants

1. **Identity Isolation**: Every `users/{userId}` document may only be created, read, and updated by the matching verified user (`request.auth.uid == userId && request.auth.token.email_verified == true`) or an admin. Listing `users` is strictly denied to prevent PII enumeration.
2. **Application Ownership**: Every `applications/{appId}` document must have `ownerId == request.auth.uid` on creation, and `ownerId` and `createdAt` are immutable thereafter. Queries (`allow list`) must enforce `resource.data.ownerId == request.auth.uid || isAdmin()`.
3. **Workflow Integrity**: Applications start with `status == 'pending'` and `stage == 0`. Stage transitions are bounded to `[0, 3]`, and terminal outcomes (`approved` / `rejected`) may only be recorded from stage `3`. Once terminal, non-admin updates are blocked.
4. **Master Gate Audit Log**: Subcollection `applications/{appId}/history/{entryId}` requires the parent `applications/{appId}` document to exist and belong to `request.auth.uid` (or admin), and entries are append-only (no client update/delete).
5. **Temporal Integrity**: `createdAt` on create and `updatedAt` on create/update must equal `request.time`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return PERMISSION_DENIED)

1. Unauthenticated read or write on `/applications/app_1`.
2. Unverified email user attempting to create `/users/{uid}` or `/applications/{appId}`.
3. Creating `/users/{otherUid}` with `uid: request.auth.uid` (path spoofing).
4. Creating `/users/{uid}` with a shadow field `isAdmin: true` or `role: "superadmin"`.
5. Updating `/users/{uid}` to change `email` or `uid` or `createdAt`.
6. Listing `/users` collection to scrape officer emails.
7. Creating `/applications/{appId}` with `ownerId: "victim_uid"`.
8. Creating `/applications/{appId}` with `status: "approved"` directly instead of `'pending'`.
9. Updating `/applications/{appId}` at stage `0` directly to `status: "approved"` (stage shortcutting).
10. Updating `/applications/{appId}` after it is `'approved'` as a non-admin user (terminal lock bypass).
11. Injecting a 2KB document ID or a 5,000-character `report` string (resource poisoning).
12. Creating `/applications/{appId}/history/{entryId}` for an application owned by another user.
