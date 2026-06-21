import { AGNES_MODELS, getAgnesClient, toRouteError } from "@/lib/agnes";

const SIZE_OPTIONS = ["1024x1024", "1024x768", "768x1024", "1536x1024"] as const;

export const runtime = "nodejs";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as {
      prompt?: unknown;
      size?: unknown;
      imageUrls?: unknown;
    };
    const prompt = typeof body.prompt === "string" ? body.prompt.trim() : "";
    const size =
      typeof body.size === "string" && SIZE_OPTIONS.includes(body.size as never)
        ? body.size
        : "1024x1024";
    const imageUrls = Array.isArray(body.imageUrls)
      ? body.imageUrls
          .filter((url): url is string => typeof url === "string")
          .map((url) => url.trim())
          .filter(Boolean)
      : [];

    if (!prompt) {
      return Response.json({ error: "请输入图片 prompt。" }, { status: 400 });
    }

    const client = getAgnesClient();
    const model = imageUrls.length ? AGNES_MODELS.imageEdit : AGNES_MODELS.imageText;
    const response = await client.images.generate({
      model,
      prompt,
      size,
      ...(imageUrls.length
        ? {
            tags: ["img2img"],
            image: imageUrls,
          }
        : {}),
    } as never);

    const firstImage = response.data?.[0] ?? null;

    return Response.json({
      model,
      url: firstImage?.url ?? null,
      b64Json: firstImage?.b64_json ?? null,
      data: response.data ?? [],
    });
  } catch (error) {
    const routeError = toRouteError(error);
    return Response.json(routeError.body, { status: routeError.status });
  }
}
