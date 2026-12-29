export const createUrlExampleForInterview = `POST /api/v1/urls
Authorization: Bearer <token>
Idempotency-Key: 9f4c26b4-0d3e-4aa1-9f56-c25f6c73a8d1
Content-Type: application/json

{
  "long_url": "https://example.com/docs/getting-started",
  "custom_alias": "my-brand",
  "expires_at": "2031-03-13T00:00:00Z"
}

201 Created
{
  "short_url": "https://short.ly/xK9b2",
  "short_code": "xK9b2",
  "expires_at": "2031-03-13T00:00:00Z"
}`;

export const urlMappingSchemaForInterview = `CREATE TABLE url_mappings (
  short_code TEXT PRIMARY KEY,
  long_url TEXT,
  owner_id UUID,
  expires_at TIMESTAMP,
  state TEXT,
  created_at TIMESTAMP
);`;
