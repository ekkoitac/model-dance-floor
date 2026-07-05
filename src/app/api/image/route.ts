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
    const imageInputs = describeImageInputs(imageUrls);

    if (!prompt) {
      await recordGenerationHistorySafely({
        kind: "image",
        model,
        status: "error",
        payload: {
          prompt,
          size,
          imageInputs,
          error: "Missing image prompt.",
        },
      });
      return Response.json({ error: "璇疯緭鍏ュ浘鐗?prompt銆?" }, { status: 400 });
    }

    const client = getAgnesClient();
    const extraBody: {
      response_format: "url";
      image?: string[];
    } = {
      response_format: "url",
    };

    if (imageUrls.length) {
      extraBody.image = imageUrls;
    }

    const response = await client.images.generate({
      model,
      prompt,
      size,
      extra_body: extraBody,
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
        imageInputs,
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
        imageInputs: describeImageInputs(imageUrls),
        error: routeError.body.error,
      },
    });
    return Response.json(routeError.body, { status: routeError.status });
  }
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
    const isBase64 = metadata.includes(";base64");

    return {
      type: "data-uri",
      mime,
      bytes: isBase64 ? estimateBase64ByteLength(data) : data.length,
    };
  });
}

function estimateBase64ByteLength(value: string) {
  const padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
  return Math.max(0, Math.floor((value.length * 3) / 4) - padding);
}
