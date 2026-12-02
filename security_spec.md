# Outlier Lab — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants

1. **Strict PII Isolation**: `/users/{userId}` contains user email and preferences and is strictly readable and writable only by `request.auth.uid == userId` (or verified admin). No blanket authenticated reads or list queries are permitted.
2. **Workspace Ownership**: `/workspaces/{workspaceId}` must have `ownerId == request.auth.uid`, valid ID format (`^[a-zA-Z0-9_\-]+$`), immutable `workspaceId`, `ownerId`, and `createdAt`, and server-enforced timestamps (`request.time`).
3. **Master Gate on Assets**: `/workspaces/{workspaceId}/assets/{assetId}` can only be read or mutated when the parent `/workspaces/{workspaceId}` exists and belongs to `request.auth.uid` (or verified admin).
4. **Terminal State Locking**: Once a `WorkspaceAsset` transitions to `status == 'archived'`, non-admin clients cannot mutate it further.
5. **No Self-Assigned Roles**: `/admins/{userId}` forbids all client writes (`allow write: if false`). Admin checks require either an `/admins/{uid}` document or verified email `naegele412@gmail.com` with `email_verified == true`.
6. **Verified Writes Only**: All write operations require `request.auth.token.email_verified == true`.

## 2. The "Dirty Dozen" Adversarial Payloads (All Must Return PERMISSION_DENIED)

1. **Unauthenticated Read**: Anonymous `GET /workspaces/aisimple`.
2. **PII Cross-User Read**: Authenticated User B reads `/users/userA`.
3. **Unverified Email Write**: Authenticated user with `email_verified: false` creates `/workspaces/ws1`.
4. **Shadow Field Injection on User**: User A updates `/users/userA` with `{ isAdmin: true, role: "admin" }`.
5. **Identity Spoofing on Workspace Create**: User A creates `/workspaces/ws2` with `ownerId: "userB"`.
6. **Owner Hijack on Update**: User A updates `/workspaces/ws1` changing `ownerId` or `createdAt`.
7. **ID Poisoning**: Creating `/workspaces/${"a".repeat(200)}` or `/workspaces/bad$id!`.
8. **Orphaned Asset Create**: Creating `/workspaces/nonexistent/assets/a1` when parent workspace does not exist.
9. **Cross-Tenant Asset Create**: User B attempts to create an asset inside User A's `/workspaces/wsA/assets/a2`.
10. **Terminal State Bypass**: User A attempts to update an asset whose existing `status` is `'archived'` back to `'draft'`.
11. **Timestamp Forgery**: Creating a workspace or asset with a client-supplied `createdAt` not equal to `request.time`.
12. **Array / Payload Exhaustion**: Creating a `WorkspaceAsset` with `tags` containing 25 items (> 10 max) or `content` exceeding 20,000 characters.
