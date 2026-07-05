# Agnes AI API Notes

Source: <https://agnes-ai.com/doc>

This repository uses the Agnes API through server-side Next.js route handlers. Keep `AGNES_API_KEY` only in environment variables and never expose it to client code.

## Base URL and Authentication

```text
AGNES_BASE_URL=https://apihub.agnes-ai.com/v1
Authorization: Bearer YOUR_API_KEY
Content-Type: application/json
```

The upstream documentation lists `https://apihub.agnes-ai.com` as the host and the API endpoints under `/v1`.

## Model Map

| Use case | Model |
| --- | --- |
| Chat, tools, image URL understanding | `agnes-2.0-flash` |
| Text-to-image | `agnes-image-2.1-flash` |
| Image editing and image-to-image | `agnes-image-2.0-flash` or `agnes-image-2.1-flash` |
| Video generation | `agnes-video-v2.0` |

## Chat Completions

Endpoint:

```text
POST https://apihub.agnes-ai.com/v1/chat/completions
```

Required fields:

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string | Use `agnes-2.0-flash`. |
| `messages` | array | Standard OpenAI-compatible message array. |

Common optional fields include `temperature`, `top_p`, `max_tokens`, `stream`, `tools`, `tool_choice`, and `chat_template_kwargs`.

Minimal request:

```bash
curl https://apihub.agnes-ai.com/v1/chat/completions \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "agnes-2.0-flash",
    "messages": [
      { "role": "user", "content": "Explain how autonomous agents use tools." }
    ]
  }'
```

Image URL input is supported by passing `messages[].content` as an array with `text` and `image_url` blocks. The image URL must be publicly accessible.

## Image Generation

Endpoint:

```text
POST https://apihub.agnes-ai.com/v1/images/generations
```

Required fields:

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string | Use `agnes-image-2.1-flash` for text-to-image. |
| `prompt` | string | Generation or edit instruction. |
| `size` | string | Example: `1024x1024`, `1024x768`, `768x1024`. |

Optional fields:

| Field | Type | Notes |
| --- | --- | --- |
| `extra_body.image` | string[] | Input images for image-to-image. Public URLs or Data URI Base64. |
| `return_base64` | boolean | Base64 output for text-to-image. |
| `extra_body.response_format` | string | Use `url` or `b64_json` when the upstream request shape supports it. |

Notes from the official docs:

- Put image-to-image inputs under `extra_body.image`, not top-level `image`.
- Do not put `response_format` at the top level of the request body.
- Do not pass `tags: ["img2img"]` for image-to-image requests.
- Image generation can take several seconds to minutes; use a generous client timeout.

Text-to-image example:

```bash
curl https://apihub.agnes-ai.com/v1/images/generations \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "agnes-image-2.1-flash",
    "prompt": "A luminous floating city above a misty canyon at sunrise, cinematic realism",
    "size": "1024x768",
    "extra_body": {
      "response_format": "url"
    }
  }'
```

Image-to-image example:

```bash
curl https://apihub.agnes-ai.com/v1/images/generations \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "agnes-image-2.0-flash",
    "prompt": "Transform the scene into a rainy cyberpunk night while preserving the composition",
    "size": "1024x768",
    "extra_body": {
      "image": [
        "https://example.com/input-image.png"
      ],
      "response_format": "url"
    }
  }'
```

Expected output fields are usually under `data[0].url` or `data[0].b64_json`.

## Video Generation

Create task endpoint:

```text
POST https://apihub.agnes-ai.com/v1/videos
```

Result endpoints:

```text
GET https://apihub.agnes-ai.com/agnesapi?video_id=<VIDEO_ID>
GET https://apihub.agnes-ai.com/v1/videos/{task_id}
```

The official docs recommend retrieving results by `video_id`. This app polls `GET /agnesapi?video_id=<VIDEO_ID>&model_name=agnes-video-v2.0` when the local ID starts with `video_`, and keeps `/v1/videos/{task_id}` as a legacy-compatible fallback for older `task_` IDs.

Create task parameters:

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `model` | string | Yes | Use `agnes-video-v2.0`. |
| `prompt` | string | Yes | Text description of the video. |
| `image` | string | No | Public image URL for single-image image-to-video. |
| `mode` | string | No | Example: `ti2vid` or `keyframes`. |
| `height` | integer | No | Default in this app: `768`. |
| `width` | integer | No | Default in this app: `1152`. |
| `num_frames` | integer | No | Must follow `8n + 1`; docs allow up to `441`. |
| `frame_rate` | number | No | Supported range: `1` to `60`. |
| `negative_prompt` | string | No | Content to avoid. |
| `extra_body.image` | array | No | Multi-image or keyframe inputs. |
| `extra_body.mode` | string | No | Example: `keyframes`. |

Video reference image notes:

- Single reference image requests should send a top-level `image` URL.
- Multi-image requests should send the image URL array under `extra_body.image`.
- The official docs require publicly accessible image URLs for image-to-video, multi-image video, and keyframe workflows.

Common frame settings:

| Target duration | Recommended parameters |
| --- | --- |
| About 3 seconds | `num_frames: 81`, `frame_rate: 24` |
| About 5 seconds | `num_frames: 121`, `frame_rate: 24` |
| About 10 seconds | `num_frames: 241`, `frame_rate: 24` |
| About 18 seconds | `num_frames: 441`, `frame_rate: 24` |

Text-to-video example:

```bash
curl -X POST https://apihub.agnes-ai.com/v1/videos \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "model": "agnes-video-v2.0",
    "prompt": "A cinematic shot of a cat walking on the beach at sunset",
    "height": 768,
    "width": 1152,
    "num_frames": 121,
    "frame_rate": 24
  }'
```

The create response can include both `task_id` and `video_id`. Terminal statuses include `completed` and `failed`; completed results include the generated video URL in the response payload.

## Local Route Contract

| Route | Method | Body / Params |
| --- | --- | --- |
| `/api/chat` | `POST` | `{ "prompt": "..." }` |
| `/api/image` | `POST` | `{ "prompt": "...", "size": "1024x1024", "imageUrls": ["..."] }` |
| `/api/video` | `POST` | `{ "prompt": "...", "width": 1152, "height": 768, "numFrames": 121, "frameRate": 24, "imageUrls": ["https://example.com/input.png"] }` |
| `/api/video/:id` | `GET` | Polls by recommended `video_id` when available, or legacy `task_id` for older tasks. |
