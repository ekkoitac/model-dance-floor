import {
  AGNES_MODELS,
  agnesFetch,
  isAllowedVideoFrameCount,
  toRouteError,
} from "@/lib/agnes";

type VideoTaskResponse = {
  id: string;
  status?: string;
  [key: string]: unknown;
};

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      prompt?: unknown;
      width?: unknown;
      height?: unknown;
      numFrames?: unknown;
      frameRate?: unknown;
    };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const width = toBoundedInteger(body.width, 256, 2048, 1152);
    const height = toBoundedInteger(body.height, 256, 2048, 768);
    const numFrames = toBoundedInteger(body.numFrames, 81, 241, 121);
    const frameRate = toBoundedInteger(body.frameRate, 1, 60, 24);

    if (!prompt) {
      return Response.json({ error: "请输入视频 prompt。" }, { status: 400 });
    }

    if (!isAllowedVideoFrameCount(numFrames)) {
      return Response.json(
        { error: "num_frames 只能选择 81、121、161 或 241。" },
        { status: 400 },
      );
    }

    const task = await agnesFetch<VideoTaskResponse>("/videos", {
      method: "POST",
      body: JSON.stringify({
        model: AGNES_MODELS.video,
        prompt,
        height,
        width,
        num_frames: numFrames,
        frame_rate: frameRate,
      }),
    });

    return Response.json({
      ...task,
      model: AGNES_MODELS.video,
    });
  } catch (error) {
    const routeError = toRouteError(error);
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
