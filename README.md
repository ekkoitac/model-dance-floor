# Agnes AI Test Page

Small Next.js test page for exercising Agnes AI chat, image, and video APIs through local server-side routes. The browser only calls this app's `/api/*` endpoints; the Agnes API key stays on the server.

Official Agnes API documentation: <https://agnes-ai.com/doc>

## Setup

Create `.env` from `.env.example` and set your API key:

```bash
AGNES_API_KEY=your_agnes_api_key
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
HISTORY_PRIVATE_KEY_B64=base64_encoded_private_key_pem
```

Install dependencies and run the dev server:

```bash
pnpm install
pnpm dev
```

Open <http://localhost:3000>.

## Encrypted Generation History

Generation results are recorded in `data/generation-history.json`. The JSON file is intended to be committed, but prompts, outputs, errors, and raw responses are encrypted.

- Public key: `config/history-public-key.pem`
- Private key: `HISTORY_PRIVATE_KEY_B64` in local `.env`
- Viewer page: <http://localhost:3000/history>

## Implemented Models

| Feature | Model | Local route | Upstream endpoint |
| --- | --- | --- | --- |
| Chat | `agnes-2.0-flash` | `POST /api/chat` | `POST /v1/chat/completions` |
| Text-to-image | `agnes-image-2.1-flash` | `POST /api/image` | `POST /v1/images/generations` |
| Image edit | `agnes-image-2.0-flash` | `POST /api/image` | `POST /v1/images/generations` |
| Video | `agnes-video-v2.0` | `POST /api/video` | `POST /v1/videos` |
| Video polling | Task ID from `/api/video` | `GET /api/video/:id` | `GET /v1/videos/{task_id}` |

See [docs/agnes-api.md](docs/agnes-api.md) for the API notes copied into this repository.

## Scripts

```bash
pnpm dev
pnpm build
pnpm start
pnpm lint
```
