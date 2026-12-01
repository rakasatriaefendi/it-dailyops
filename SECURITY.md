# Security and data handling

- The production Worker validates the Access application token with the team JWKS, RS256, exact issuer and audience, expiration and an email allowlist. Set the approved HTTPS origin and protect the hostname through an Access policy. The default preview configuration is disabled. The production module contains no development identity.
- Users can view and modify their own reports, photos and activities. Admins can edit shared templates, holidays and storage settings. JSON writes require a matching Origin and an application header. Configure the production per-identity write limit, which applies per Cloudflare location.
- The B2 bucket is private with SSE-B2. The Worker holds the bucket-restricted signing credentials and streams authorized images with explicit MIME type and no-store headers. Browser canvas re-encoding strips incoming metadata on the normal upload path. Request size, MIME, signatures and dimensions are checked before storage.
- Security headers limit framing, script origins, cross-origin resource loading and device permissions. The service worker contains no report or photo cache. User text is rendered through React and exported as typed strings in Excel.
- Keep D1, B2, credentials, and backups in approved accounts and storage. Exclude patient data, medical records, passwords, sensitive network configurations and unauthorized photos. Review legacy content with BHCC before approving any cloud import. Only approved administrators should hold Wrangler credentials.
- Audit captures actions, versions and correlation IDs. Avoid operational secrets in notes. The application never logs request bodies or tokens to Worker console. Use the request ID to investigate errors.
- The single-audience production setup assumes one approved hostname and one Access application. When moving to a custom domain, update the origin, AUD and policy consistently.

[Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).
