# Backend API

Same-origin JSON API. Cookie sessions are HttpOnly, SameSite and Secure on HTTPS. Mutating requests reject a foreign Origin. Read-only anonymous library preview is available without allocating accounts.

| Method | Path | Purpose |
|---|---|---|
| GET | /api/status | Backend status and capabilities |
| GET | /api/session | Current account identity |
| GET | /api/library | Account, revision, ordered books |
| POST | /api/auth/guest | Create or resume private guest session |
| POST | /api/auth/register | Create account or upgrade guest, returns one-time recovery key |
| POST | /api/auth/login | Sign in with recovery key |
| POST | /api/auth/logout | Revoke current session |
| POST | /api/auth/rotate | Rotate key and invalidate other sessions |
| DELETE | /api/account | Permanently delete account, books and media |
| PATCH | /api/library | Revision-checked incremental book changes |
| GET, HEAD | /api/media/:id | Account-scoped image response |
| GET | /api/proxy?url=... | Allowlisted public metadata queries |
| GET | /api/spine-search?q=... | Optional Brave image search |
| GET | /api/spine-image?... | Signed image proxy |

### Example JSON

Register: `{"name":"My shelf"}`. Login: `{"key":"spine_..."}`. Delete account: `{"confirm":"DELETE"}`.

PATCH library:
```json
{
  "revision": 0,
  "upserts": [
    {"id":"book-123", "title":"My book", "author":"Author", "heightCm":22, "ratio":0.11, "read":false, "img":"data:image/jpeg;base64,...", "source":"user-cropped-online"}
  ],
  "removes": [],
  "order": ["book-123", "...existing book ids in desired order"]
}
```
The order array must enumerate every remaining book exactly once. On a successful image change the response includes a replacements map from id to private media URL. Use the returned revision for the next PATCH. The client computes this diff automatically. A 409 means another device changed the library; reload before retrying. Invalid requests return 400, unauthenticated protected requests 401, forbidden requests 403, unknown media 404, rate limit 429, provider failures 502/503. Compression and maximum item/body limits are enforced. Search proxy is not an unrestricted URL fetch service.

Database tables: accounts, sessions, books, media, rate_limits. Foreign-key cascades remove dependent records on account deletion. The scheduled Worker removes expired sessions/rate counters and eligible inactive guest accounts.
