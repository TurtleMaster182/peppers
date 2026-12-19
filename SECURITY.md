# Chat security and deployment

## Required before enabling chat

Configure this **server-side** Vercel environment variable for the intended
Preview/Production environment, then redeploy:

- `GEMINI_API_KEY` holds just the Gemini API key from Google AI Studio.

Never add these values to public JavaScript or commits. `.env*` and `.vercel/`
are ignored; `.env.example` contains names only. If a credential was previously
published, deleting the file does not revoke the credential: rotate it.

The endpoint returns HTTP 503 when the key is missing. If Gemini fails,
the widget shows an error and restores the question for a manual retry.

## Diagnose a 502

Copy the `CHAT-…` reference at the end of the widget error. For requests
rejected before streaming, it is also in the `X-Chat-Error` response header.
Only fixed labels and numeric HTTP statuses appear in these references.

- `CHAT-CONFIG` or `CHAT-FORMAT` means the deployment has no usable key.
- In `CHAT-403-REFERRER`, the number is the upstream HTTP status. Check the key's referrer restrictions for server use. Other labels include `IP`, `SERVICE`, `ACCESS`, `AUTH`, `EXPIRED`, `MODEL`, and `QUOTA`.
- `CHAT-502-HTTP` means the provider returned 502 without a recognized reason. `CHAT-HTTP-502` means the browser received a 502 without a usable API error message.
- `CHAT-CONNECTION` and `CHAT-CLIENT-TIMEOUT` describe browser failures.
- `CHAT-DNS`, `CHAT-CONNECT`, `CHAT-TLS`, `CHAT-RESET`, and `CHAT-TIMEOUT` indicate a server lookup, connection, certificate, socket reset, or timeout error. `CHAT-NETWORK` covers other fetch failures.
- `CHAT-REDIRECT` means the provider redirected the request. The server stops before sending credentials to another location.
- `CHAT-RESPONSE` means the server received a response but could not open it. `CHAT-STREAM` means the answer did not finish normally.

In the runtime logs for the deployment you tested, filter for `[chat] Gemini request failed`.
Each unsuccessful attempt records the model, upstream HTTP status (0 if no
response arrived), and a code from a fixed list.

- `KEY_FORMAT` means the value contains whitespace or an assignment. Paste only the key value.
- `API_KEY_INVALID` or `API_KEY_EXPIRED` means to check the key in Google AI Studio.
- For `PERMISSION_DENIED`, `SERVICE_DISABLED`, or a blocked key, check Gemini API access and the key's server-side restrictions for its Google project.
- For `NOT_FOUND`, check that the configured model is available to the Google project.
- For `RESOURCE_EXHAUSTED`, check usage and quota. For `NETWORK` or `TIMEOUT`, check connectivity and provider availability.

After changing a Vercel variable, redeploy the affected environment. Share only the model, status, and code when reporting a failure.

## Enforced boundaries

- Maximum body: 32 KiB, measured while reading, even without Content-Length.
- Body read deadline: 5 seconds. JSON only; compressed requests rejected.
- 1–10 messages; `user`/`assistant` roles only; non-empty strings up to 2,000
  UTF-16 code units each and 8,000 in total. Final message must be from a user.
- Each question makes at most one Gemini request with a 500-output-token limit.
- Each model attempt has an 8-second deadline, including response streaming.
  Client cancellation also cancels the provider request.
- Provider stream: maximum 256 KiB and 16,000 output characters. Raw provider
  bodies and generated chat text are not logged or returned as diagnostics.
- Same-origin browser requests only. This is not authentication: scripts can
  forge Origin.
- Plain text rendering of chat output; repeated submission is blocked while a
  response is pending. Client history is bounded and fetch has a deadline.
- CSP restricts executable scripts to local assets and the two exact CDN script
  paths; SHA-384 integrity attributes verify those CDN files. Framing, plugins,
  and base-tag injection are blocked. Inline styles remain allowed because the
  3D renderer applies canvas dimensions dynamically.

There is no application-level request rate limit or shared daily usage cap.
Request and output limits bound individual calls, but do not cap total usage.
Model output is untrusted; public team context is not
confidential and prompts are not an authorization boundary.

## Verification

Run with Node 22 or newer:

```sh
node --test tests/security.test.mjs
```

Tests use mocked Gemini responses. They cover malformed and large
requests, rejected origins, operation with only a Gemini key, response sanitization,
stream parsing/limits/deadlines, cancellation, and duplicate widget submissions.
They do not certify live model availability or Vercel
routing. Before merging, verify a configured preview can complete one chat,
returns the configured security headers, and still loads the shared robot viewer and
external fonts/images without CSP errors. Confirm a blocked-origin request gets
403.

Reference documentation:
- https://vercel.com/docs/project-configuration/vercel-json
