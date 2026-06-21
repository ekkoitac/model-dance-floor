import { AGNES_MODELS, getAgnesClient, toRouteError } from "@/lib/agnes";
import { recordGenerationHistorySafely } from "@/lib/generation-history";

const SIZE_OPTIONS = ["1024x1024", "1024x768", "768x1024", "1536x1024"] as const;

export const runtime = "nodejs";

export async function POST(request: Request) {
  let prompt = "";
  let size = "1024x1024";
  let imageUrls: string[] = [];
  let model: string = AGNES_MODELS.imageText;

  try {
    const body = (await request.json()) as {
      prompt?: unknown;
      size?: unknown;
      imageUrls?: unknown;
    };
    prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    size =
      typeof body.size === "string" && SIZE_OPTIONS.includes(body.size as never)
        ? body.size
        : "1024x1024";
    imageUrls = Array.isArray(body.imageUrls)
      ? body.imageUrls
          .filter((url): url is string => typeof url === "string")
          .map((url) => url.trim())
          .filter(Boolean)
      : [];
    model = imageUrls.length ? AGNES_MODELS.imageEdit : AGNES_MODELS.imageText;

    if (!prompt) {
      await recordGenerationHistorySafely({
        kind: "image",
        model,
        status: "error",
        payload: {
          prompt,
          size,
          imageUrls,
          error: "Missing image prompt.",
        },
      });
      return Response.json({ error: "璇疯緭鍏ュ浘鐗?prompt銆?" }, { status: 400 });
    }

    const client = getAgnesClient();
    const response = await client.images.generate({
      model,
      prompt,
      size,
      ...(imageUrls.length
        ? {
            image: imageUrls,
          }
        : {}),
    } as never);

    const firstImage = response.data?.[0] ?? null;
    const result = {
      model,
      url: firstImage?.url ?? null,
      b64Json: firstImage?.b64_json ?? null,
      data: response.data ?? [],
    };

    await recordGenerationHistorySafely({
      kind: "image",
      model,
      status: "success",
      payload: {
        prompt,
        size,
        imageUrls,
        result,
      },
    });

    return Response.json(result);
  } catch (error) {
    const routeError = toRouteError(error);
    await recordGenerationHistorySafely({
      kind: "image",
      model,
      status: "error",
      payload: {
        prompt,
        size,
        imageUrls,
        error: routeError.body.error,
      },
    });
    return Response.json(routeError.body, { status: routeError.status });
  }
}
