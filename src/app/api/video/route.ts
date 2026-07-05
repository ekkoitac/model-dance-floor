import {
  AGNES_MODELS,
  agnesFetch,
  isAllowedVideoFrameCount,
  toRouteError,
} from "@/lib/agnes";
import {
  HistoryStatus,
  recordGenerationHistorySafely,
} from "@/lib/generation-history";

type VideoTaskResponse = {
  id?: string;
  task_id?: string;
  video_id?: string;
  status?: string;
  [key: string]: unknown;
};

export const runtime = "nodejs";

export async function POST(request: Request) {
  let prompt = "";
  let width = 1152;
  let height = 768;
  let numFrames = 121;
  let frameRate = 24;
  let imageUrls: string[] = [];

  try {
    const body = (await request.json()) as {
      prompt?: unknown;
      width?: unknown;
      height?: unknown;
      numFrames?: unknown;
      frameRate?: unknown;
      imageUrls?: unknown;
    };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    width = toBoundedInteger(body.width, 256, 2048, 1152);
    height = toBoundedInteger(body.height, 256, 2048, 768);
    numFrames = toBoundedInteger(body.numFrames, 81, 241, 121);
    frameRate = toBoundedInteger(body.frameRate, 1, 60, 24);
    imageUrls = normalizeImageUrls(body.imageUrls);
    const imageInputs = describeImageInputs(imageUrls);
    const hasInvalidImageInput = imageUrls.some((url) => !isAcceptedImageInput(url));

    if (!prompt) {
      await recordGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        payload: {
          prompt,
          width,
          height,
          numFrames,
          frameRate,
          imageInputs,
          error: "Missing video prompt.",
        },
      });
      return Response.json({ error: "请输入视频 prompt。" }, { status: 400 });
    }

    if (hasInvalidImageInput) {
      const error =
        "视频参考图只支持 http(s) URL 或图片 Data URI。";
      await recordGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        payload: {
          prompt,
          width,
          height,
          numFrames,
          frameRate,
          imageInputs,
          error,
        },
      });
      return Response.json({ error }, { status: 400 });
    }

    if (!isAllowedVideoFrameCount(numFrames)) {
      await recordGenerationHistorySafely({
        kind: "video",
        model: AGNES_MODELS.video,
        status: "error",
        payload: {
          prompt,
          width,
          height,
          numFrames,
          frameRate,
          imageInputs,
          error: "Invalid num_frames.",
        },
      });
      return Response.json(
        { error: "num_frames 只能选择 81、121、161 或 241。" },
        { status: 400 },
      );
    }

    const requestBody: {
      model: string;
      prompt: string;
      height: number;
      width: number;
      num_frames: number;
      frame_rate: number;
      image?: string;
      extra_body?: {
        image: string[];
      };
    } = {
      model: AGNES_MODELS.video,
      prompt,
      height,
      width,
      num_frames: numFrames,
      frame_rate: frameRate,
    };

    if (imageUrls.length === 1) {
      requestBody.image = imageUrls[0];
    } else if (imageUrls.length > 1) {
      requestBody.extra_body = {
        image: imageUrls,
      };
    }

    const task = await agnesFetch<VideoTaskResponse>("/videos", {
      method: "POST",
      body: JSON.stringify(requestBody),
    });
    const taskId = task.id ?? task.task_id;
    const pollId = task.video_id ?? taskId;
    const result = {
      ...task,
      id: pollId,
      task_id: taskId,
      model: AGNES_MODELS.video,
    };

    await recordGenerationHistorySafely({
      kind: "video",
      model: AGNES_MODELS.video,
      status: toHistoryStatus(task.status) ?? "submitted",
      taskId: pollId,
      payload: {
        prompt,
        width,
        height,
        numFrames,
        frameRate,
        imageInputs,
        result,
      },
    });

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);
    await recordGenerationHistorySafely({
      kind: "video",
      model: AGNES_MODELS.video,
      status: "error",
      payload: {
        prompt,
        width,
        height,
        numFrames,
        frameRate,
        imageInputs: describeImageInputs(imageUrls),
        error: routeError.body.error,
      },
    });
    return Response.json(routeError.body, { status: routeError.status });
  }
}

function toBoundedInteger(
  value: unknown,
  min: number,
  max: number,
  fallback: number,
) {
  const parsed = typeof value === "number" ? value : Number(value);

  if (!Number.isInteger(parsed)) {
    return fallback;
  }

  return Math.min(Math.max(parsed, min), max);
}

function normalizeImageUrls(value: unknown) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((url): url is string => typeof url === "string")
    .map((url) => url.trim())
    .filter(Boolean);
}

function isAcceptedImageInput(value: string) {
  return isHttpUrl(value) || isImageDataUri(value);
}

function isHttpUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

function isImageDataUri(value: string) {
  const [metadata, data = ""] = value.split(",", 2);
  return /^data:image\/[a-z0-9.+-]+;base64$/i.test(metadata) && Boolean(data);
}

function describeImageInputs(imageUrls: string[]) {
  return imageUrls.map((input) => {
    if (!input.startsWith("data:")) {
      return {
        type: "url",
        url: input,
      };
    }

    const [metadata, data = ""] = input.split(",", 2);
    const mime = metadata.match(/^data:([^;,]+)/)?.[1] ?? "unknown";

    return {
      type: "data-uri",
      mime,
      bytes: estimateBase64ByteLength(data),
    };
  });
}

function estimateBase64ByteLength(value: string) {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}

function toHistoryStatus(status: unknown): HistoryStatus | null {
  if (typeof status !== "string") {
    return null;
  }

  const normalized = status.toLowerCase();
  const allowed: HistoryStatus[] = [
    "submitted",
    "processing",
    "completed",
    "failed",
    "cancelled",
    "canceled",
    "error",
  ];

  return allowed.includes(normalized as HistoryStatus)
    ? (normalized as HistoryStatus)
    : null;
}
