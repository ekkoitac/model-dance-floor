"use client";

import Link from "next/link";
import {
  ChangeEvent,
  ClipboardEvent,
  FormEvent,
  useEffect,
  useRef,
  useState,
} from "react";
import styles from "./page.module.css";

const imageSizes = ["1024x1024", "1024x768", "768x1024", "1536x1024"];
const frameOptions = [81, 121, 161, 241];
const terminalStatuses = new Set(["completed", "failed", "cancelled", "canceled"]);
const maxReferenceImageBytes = 10 * 1024 * 1024;

type LoadState = "idle" | "loading" | "success" | "error";

type ChatResult = {
  model: string;
  content: string;
  usage?: unknown;
};

type ImageResult = {
  model: string;
  url: string | null;
  b64Json: string | null;
};

type ReferenceImage = {
  dataUrl: string;
  name: string;
  size: number;
};

type AddedReferenceImage = ReferenceImage & {
  id: string;
};

type VideoSubmitResult = {
  id: string;
  task_id?: string;
  video_id?: string;
  model?: string;
  status?: string;
  [key: string]: unknown;
};

type VideoPollResult = {
  id?: string;
  status?: string;
  video_url?: string;
  videoUrl?: string;
  url?: string;
  error?: string;
  [key: string]: unknown;
};

export default function Home() {
  const [chatPrompt, setChatPrompt] = useState("用一句话介绍你自己");
  const [chatState, setChatState] = useState<LoadState>("idle");
  const [chatResult, setChatResult] = useState<ChatResult | null>(null);
  const [chatError, setChatError] = useState("");

  const [imagePrompt, setImagePrompt] = useState("一只橘猫坐在未来感工作台旁，电影光效");
  const [imageSize, setImageSize] = useState("1024x1024");
  const [imageReferences, setImageReferences] = useState<AddedReferenceImage[]>([]);
  const [imageState, setImageState] = useState<LoadState>("idle");
  const [imageResult, setImageResult] = useState<ImageResult | null>(null);
  const [imageError, setImageError] = useState("");

  const [videoPrompt, setVideoPrompt] = useState("海边日落，猫在沙滩上漫步");
  const [videoWidth, setVideoWidth] = useState(1152);
  const [videoHeight, setVideoHeight] = useState(768);
  const [numFrames, setNumFrames] = useState(121);
  const [frameRate, setFrameRate] = useState(24);
  const [videoReferences, setVideoReferences] = useState<AddedReferenceImage[]>([]);
  const [videoState, setVideoState] = useState<LoadState>("idle");
  const [videoTask, setVideoTask] = useState<VideoSubmitResult | null>(null);
  const [videoResult, setVideoResult] = useState<VideoPollResult | null>(null);
  const [videoError, setVideoError] = useState("");
  const [previewReference, setPreviewReference] = useState<ReferenceImage | null>(null);
  const imageReferenceInputRef = useRef<HTMLInputElement>(null);
  const pollCountRef = useRef(0);

  const imageSource = imageResult?.url
    ? imageResult.url
    : imageResult?.b64Json
      ? `data:image/png;base64,${imageResult.b64Json}`
      : "";
  const imageReferenceUrls = imageReferences.map((reference) => reference.dataUrl);
  const videoSource = readVideoSource(videoResult) || readVideoSource(videoTask);
  const videoReferenceUrls = videoReferences.map((reference) => reference.dataUrl);

  async function handleChatSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setChatState("loading");
    setChatError("");
    setChatResult(null);

    try {
      const data = await postJson<ChatResult>("/api/chat", { prompt: chatPrompt });
      setChatResult(data);
      setChatState("success");
    } catch (error) {
      setChatError(toDisplayError(error));
      setChatState("error");
    }
  }

  async function handleImageSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImageState("loading");
    setImageError("");
    setImageResult(null);

    try {
      const data = await postJson<ImageResult>("/api/image", {
        prompt: imagePrompt,
        size: imageSize,
        imageUrls: imageReferenceUrls,
      });
      setImageResult(data);
      setImageState("success");
    } catch (error) {
      setImageError(toDisplayError(error));
      setImageState("error");
    }
  }

  async function handleReferenceImageChange(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);

    if (!files.length) {
      return;
    }

    try {
      await addImageReferencesFromFiles(files);
    } catch (error) {
      setImageError(toDisplayError(error));
      event.target.value = "";
    }
  }

  async function handleReferenceImagePaste(event: ClipboardEvent<HTMLFormElement>) {
    const imageItems = Array.from(event.clipboardData.items).filter(
      (item) => item.kind === "file" && item.type.startsWith("image/"),
    );

    if (!imageItems.length) {
      return;
    }

    event.preventDefault();
    const files = imageItems
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));

    if (!files.length) {
      setImageError("无法读取剪贴板图片。");
      return;
    }

    try {
      await addImageReferencesFromFiles(files, "粘贴的参考图");
    } catch (error) {
      setImageError(toDisplayError(error));
    }
  }

  async function addImageReferencesFromFiles(files: File[], fallbackName = "参考图") {
    const references = await Promise.all(
      files.map((file, index) =>
        readReferenceImageFromFile(file, `${fallbackName} ${index + 1}`),
      ),
    );
    setImageReferences((current) => [
      ...current,
      ...references.map((reference) => ({
        ...reference,
        id: createReferenceId(reference),
      })),
    ]);
    setImageError("");

    if (imageReferenceInputRef.current) {
      imageReferenceInputRef.current.value = "";
    }
  }

  function removeImageReference(removeId: string) {
    setImageReferences((current) =>
      current.filter((reference) => reference.id !== removeId),
    );
    setPreviewReference(null);

    if (imageReferenceInputRef.current) {
      imageReferenceInputRef.current.value = "";
    }
  }

  async function handleVideoSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setVideoState("loading");
    setVideoError("");
    setVideoTask(null);
    setVideoResult(null);
    pollCountRef.current = 0;

    try {
      const data = await postJson<VideoSubmitResult>("/api/video", {
        prompt: videoPrompt,
        width: videoWidth,
        height: videoHeight,
        numFrames,
        frameRate,
        imageUrls: videoReferenceUrls,
      });
      setVideoTask(data);
      setVideoResult(data);
    } catch (error) {
      setVideoError(toDisplayError(error));
      setVideoState("error");
    }
  }

  async function handleVideoReferencePaste(event: ClipboardEvent<HTMLFormElement>) {
    const imageItems = Array.from(event.clipboardData.items).filter(
      (item) => item.kind === "file" && item.type.startsWith("image/"),
    );

    if (!imageItems.length) {
      return;
    }

    event.preventDefault();

    const files = imageItems
      .map((item) => item.getAsFile())
      .filter((file): file is File => Boolean(file));

    if (!files.length) {
      setVideoError("无法读取剪贴板图片。");
      return;
    }

    try {
      const references = await Promise.all(
        files.map((file, index) =>
          readReferenceImageFromFile(file, `粘贴的视频参考图 ${index + 1}`),
        ),
      );
      setVideoReferences((current) => [
        ...current,
        ...references.map((reference) => ({
          ...reference,
          id: createReferenceId(reference),
        })),
      ]);
      setVideoError("");
    } catch (error) {
      setVideoError(toDisplayError(error));
    }
  }

  function removeVideoReference(removeId: string) {
    setVideoReferences((current) =>
      current.filter((reference) => reference.id !== removeId),
    );
    setPreviewReference(null);
  }

  useEffect(() => {
    if (
      !videoTask?.id ||
      videoState === "error" ||
      (videoState === "success" && videoSource)
    ) {
      return;
    }

    const timer = window.setInterval(async () => {
      pollCountRef.current += 1;

      if (pollCountRef.current > 60) {
        window.clearInterval(timer);
        setVideoError("轮询已停止：超过 60 次仍未完成，请稍后用任务 ID 重试。");
        setVideoState("error");
        return;
      }

      try {
        const response = await fetch(`/api/video/${encodeURIComponent(videoTask.id)}`, {
          cache: "no-store",
        });
        const data = (await response.json()) as VideoPollResult;

        if (!response.ok) {
          if (isTransientPollStatus(response.status)) {
            setVideoError(`${readApiError(data)} 将继续重试。`);
            return;
          }

          throw new Error(readApiError(data));
        }

        setVideoResult(data);
        setVideoError("");

        const status = data.status?.toLowerCase();
        if (status && terminalStatuses.has(status)) {
          const hasVideoSource = Boolean(readVideoSource(data));

          if (status === "completed" && !hasVideoSource) {
            setVideoError("视频已完成，正在继续获取视频 URL。");
            return;
          }

          window.clearInterval(timer);
          setVideoState(status === "completed" ? "success" : "error");

          if (status !== "completed") {
            setVideoError(data.error ?? `视频任务状态为 ${data.status}。`);
          }
        }
      } catch (error) {
        window.clearInterval(timer);
        setVideoError(toDisplayError(error));
        setVideoState("error");
      }
    }, 10000);

    return () => window.clearInterval(timer);
  }, [videoSource, videoState, videoTask]);

  useEffect(() => {
    if (!previewReference) {
      return;
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setPreviewReference(null);
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewReference]);

  return (
    <main className={styles.page}>
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>Agnes AI API</p>
          <h1>对话、图片、视频模型测试台</h1>
          <p className={styles.summary}>
            后端读取 <code>AGNES_API_KEY</code> 并代理请求，浏览器只调用本地
            Next API 路由。
          </p>
        </div>
        <dl className={styles.modelList} aria-label="已接入模型">
          <div>
            <dt>对话</dt>
            <dd>agnes-2.0-flash</dd>
          </div>
          <div>
            <dt>图片</dt>
            <dd>agnes-image-2.1-flash</dd>
          </div>
          <div>
            <dt>视频</dt>
            <dd>agnes-video-v2.0</dd>
          </div>
        </dl>
      </section>

      <section className={styles.workspace}>
        <Link className={styles.historyLink} href="/history">
          生成历史
        </Link>
        <Panel
          title="对话"
          description="/v1/chat/completions"
          state={chatState}
          error={chatError}
        >
          <form className={styles.form} onSubmit={handleChatSubmit}>
            <label>
              Prompt
              <textarea
                value={chatPrompt}
                onChange={(event) => setChatPrompt(event.target.value)}
                rows={4}
              />
            </label>
            <button type="submit" disabled={chatState === "loading"}>
              {chatState === "loading" ? "请求中..." : "发送对话"}
            </button>
          </form>
          {chatResult ? (
            <ResultBlock label={chatResult.model}>
              <p>{chatResult.content}</p>
            </ResultBlock>
          ) : null}
        </Panel>

        <Panel
          title="图片"
          description="/v1/images/generations"
          state={imageState}
          error={imageError}
        >
          <form
            className={styles.form}
            onPaste={handleReferenceImagePaste}
            onSubmit={handleImageSubmit}
          >
            <label>
              Prompt
              <textarea
                value={imagePrompt}
                onChange={(event) => setImagePrompt(event.target.value)}
                rows={4}
              />
            </label>
            <label>
              尺寸
              <select
                value={imageSize}
                onChange={(event) => setImageSize(event.target.value)}
              >
                {imageSizes.map((size) => (
                  <option key={size} value={size}>
                    {size}
                  </option>
                ))}
              </select>
            </label>
            <label>
              参考图
              <input
                ref={imageReferenceInputRef}
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={handleReferenceImageChange}
              />
            </label>
            <div
              className={styles.pasteTarget}
              role="textbox"
              tabIndex={0}
              aria-label="图片参考图"
            >
              粘贴一张或多张图片添加参考图
            </div>
            {imageReferences.length ? (
              <div className={styles.referenceList}>
                {imageReferences.map((reference, index) => (
                  <div className={styles.referencePreview} key={reference.id}>
                    <div className={styles.referenceThumb}>
                      <button
                        className={styles.previewReferenceButton}
                        type="button"
                        onClick={() => setPreviewReference(reference)}
                        aria-label={`放大查看图片参考图 ${index + 1}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={reference.dataUrl} alt={`图片参考图 ${index + 1}`} />
                      </button>
                      <button
                        className={styles.removeReferenceButton}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          removeImageReference(reference.id);
                        }}
                        disabled={imageState === "loading"}
                        aria-label={`删除图片参考图 ${index + 1}`}
                      >
                        ×
                      </button>
                    </div>
                    <div>
                      <strong>{reference.name}</strong>
                      <span>{formatFileSize(reference.size)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <button type="submit" disabled={imageState === "loading"}>
              {imageState === "loading" ? "生成中..." : "生成图片"}
            </button>
          </form>
          {imageResult ? (
            <ResultBlock label={imageResult.model}>
              {imageSource ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img className={styles.generatedImage} src={imageSource} alt={imagePrompt} />
              ) : (
                <p>接口已返回，但未包含图片 URL 或 base64 数据。</p>
              )}
              {imageResult.url ? (
                <a className={styles.outputLink} href={imageResult.url} target="_blank">
                  打开图片 URL
                </a>
              ) : null}
            </ResultBlock>
          ) : null}
        </Panel>

        <Panel
          title="视频"
          description="/v1/videos"
          state={videoState}
          error={videoError}
        >
          <form
            className={styles.form}
            onPaste={handleVideoReferencePaste}
            onSubmit={handleVideoSubmit}
          >
            <label>
              Prompt
              <textarea
                value={videoPrompt}
                onChange={(event) => setVideoPrompt(event.target.value)}
                rows={4}
              />
            </label>
            <div
              className={styles.pasteTarget}
              role="textbox"
              tabIndex={0}
              aria-label="视频参考图"
            >
              粘贴图片添加参考图
            </div>
            {videoReferences.length ? (
              <div className={styles.referenceList}>
                {videoReferences.map((reference, index) => (
                  <div className={styles.referencePreview} key={reference.id}>
                    <div className={styles.referenceThumb}>
                      <button
                        className={styles.previewReferenceButton}
                        type="button"
                        onClick={() => setPreviewReference(reference)}
                        aria-label={`放大查看视频参考图 ${index + 1}`}
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img src={reference.dataUrl} alt={`视频参考图 ${index + 1}`} />
                      </button>
                      <button
                        className={styles.removeReferenceButton}
                        type="button"
                        onClick={(event) => {
                          event.stopPropagation();
                          removeVideoReference(reference.id);
                        }}
                        disabled={videoState === "loading"}
                        aria-label={`删除视频参考图 ${index + 1}`}
                      >
                        ×
                      </button>
                    </div>
                    <div>
                      <strong>{reference.name}</strong>
                      <span>{formatFileSize(reference.size)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className={styles.fieldGrid}>
              <label>
                宽
                <input
                  type="number"
                  min={256}
                  max={2048}
                  step={16}
                  value={videoWidth}
                  onChange={(event) => setVideoWidth(Number(event.target.value))}
                />
              </label>
              <label>
                高
                <input
                  type="number"
                  min={256}
                  max={2048}
                  step={16}
                  value={videoHeight}
                  onChange={(event) => setVideoHeight(Number(event.target.value))}
                />
              </label>
              <label>
                帧数
                <select
                  value={numFrames}
                  onChange={(event) => setNumFrames(Number(event.target.value))}
                >
                  {frameOptions.map((option) => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                帧率
                <input
                  type="number"
                  min={1}
                  max={60}
                  value={frameRate}
                  onChange={(event) => setFrameRate(Number(event.target.value))}
                />
              </label>
            </div>
            <button type="submit" disabled={videoState === "loading"}>
              {videoState === "loading" ? "提交并轮询..." : "生成视频"}
            </button>
          </form>
          {videoTask ? (
            <ResultBlock label={videoTask.model ?? "agnes-video-v2.0"}>
              <p>
                轮询 ID：<code>{videoTask.id}</code>
              </p>
              {videoTask.task_id && videoTask.task_id !== videoTask.id ? (
                <p>
                  任务 ID：<code>{videoTask.task_id}</code>
                </p>
              ) : null}
              <p>
                状态：<strong>{videoResult?.status ?? videoTask.status ?? "submitted"}</strong>
              </p>
              <div className={styles.videoViewer}>
                <div className={styles.videoViewerHeader}>
                  <h3>视频观看</h3>
                  <span>{videoSource ? "可播放" : "等待视频 URL"}</span>
                </div>
                {videoSource ? (
                  <video
                    className={styles.generatedVideo}
                    controls
                    playsInline
                    preload="metadata"
                    src={videoSource}
                  >
                    您的浏览器不支持视频播放。
                  </video>
                ) : (
                  <div className={styles.videoPlaceholder}>
                    视频生成完成后会在这里显示播放器。
                  </div>
                )}
              </div>
              {videoSource ? (
                <a className={styles.outputLink} href={videoSource} target="_blank">
                  打开视频 URL
                </a>
              ) : null}
            </ResultBlock>
          ) : null}
        </Panel>
      </section>
      {previewReference ? (
        <div
          className={styles.imagePreviewOverlay}
          role="dialog"
          aria-modal="true"
          aria-label={previewReference.name}
          onClick={() => setPreviewReference(null)}
        >
          <div
            className={styles.imagePreviewDialog}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              className={styles.closePreviewButton}
              type="button"
              onClick={() => setPreviewReference(null)}
              aria-label="关闭图片预览"
            >
              ×
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={previewReference.dataUrl} alt={previewReference.name} />
            <div className={styles.imagePreviewCaption}>
              <strong>{previewReference.name}</strong>
              <span>{formatFileSize(previewReference.size)}</span>
            </div>
          </div>
        </div>
      ) : null}
    </main>
  );
}

function Panel({
  title,
  description,
  state,
  error,
  children,
}: {
  title: string;
  description: string;
  state: LoadState;
  error: string;
  children: React.ReactNode;
}) {
  return (
    <article className={styles.panel}>
      <header className={styles.panelHeader}>
        <div>
          <h2>{title}</h2>
          <p>{description}</p>
        </div>
        <span className={styles.status} data-state={state}>
          {state}
        </span>
      </header>
      {children}
      {error ? <p className={styles.error}>{error}</p> : null}
    </article>
  );
}

function ResultBlock({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className={styles.result}>
      <p className={styles.resultLabel}>{label}</p>
      {children}
    </div>
  );
}

async function postJson<T>(url: string, body: unknown): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = (await response.json()) as T & { error?: string };

  if (!response.ok) {
    throw new Error(readApiError(data));
  }

  return data;
}

async function readReferenceImageFromFile(file: File, fallbackName = "参考图") {
  if (!file.type.startsWith("image/")) {
    throw new Error("请添加图片文件。");
  }

  if (file.size > maxReferenceImageBytes) {
    throw new Error("参考图不能超过 10MB。");
  }

  return {
    dataUrl: await readFileAsDataUrl(file),
    name: file.name || fallbackName,
    size: file.size,
  };
}

function readFileAsDataUrl(file: File) {
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();

    reader.addEventListener("load", () => {
      if (typeof reader.result === "string") {
        resolve(reader.result);
        return;
      }

      reject(new Error("无法读取参考图。"));
    });
    reader.addEventListener("error", () => {
      reject(new Error("无法读取参考图。"));
    });
    reader.readAsDataURL(file);
  });
}

function formatFileSize(bytes: number) {
  if (bytes < 1024) {
    return `${bytes} B`;
  }

  const kib = bytes / 1024;

  if (kib < 1024) {
    return `${kib.toFixed(1)} KB`;
  }

  return `${(kib / 1024).toFixed(1)} MB`;
}

function createReferenceId(reference: ReferenceImage) {
  return `${reference.name}-${reference.size}-${Date.now()}-${Math.random()
    .toString(36)
    .slice(2)}`;
}

function readVideoSource(value: unknown): string {
  if (typeof value === "string" && isPlayableVideoSource(value)) {
    return value;
  }

  const directSource = readVideoSourceByKnownKeys(value);

  if (directSource) {
    return directSource;
  }

  if (Array.isArray(value)) {
    for (const item of value) {
      const source = readVideoSource(item);

      if (source) {
        return source;
      }
    }

    return "";
  }

  if (!isRecord(value)) {
    return "";
  }

  for (const nestedKey of [
    "data",
    "result",
    "output",
    "outputs",
    "video",
    "videos",
    "file",
    "files",
    "metadata",
  ]) {
    const source = readVideoSource(value[nestedKey]);

    if (source) {
      return source;
    }
  }

  for (const [key, nestedValue] of Object.entries(value)) {
    if (
      typeof nestedValue === "string" &&
      isVideoUrlKey(key) &&
      isPlayableVideoSource(nestedValue)
    ) {
      return nestedValue;
    }
  }

  return "";
}

function readVideoSourceByKnownKeys(value: unknown) {
  if (!isRecord(value)) {
    return "";
  }

  for (const key of [
    "video_url",
    "videoUrl",
    "url",
    "output_url",
    "outputUrl",
    "download_url",
    "downloadUrl",
    "file_url",
    "fileUrl",
    "media_url",
    "mediaUrl",
    "play_url",
    "playUrl",
    "result_url",
    "resultUrl",
    "source",
    "src",
  ]) {
    const source = value[key];

    if (typeof source === "string" && isPlayableVideoSource(source)) {
      return source;
    }
  }

  return "";
}

function isVideoUrlKey(key: string) {
  const normalized = key.toLowerCase();
  return (
    normalized.includes("url") ||
    normalized.includes("source") ||
    normalized === "src"
  );
}

function isPlayableVideoSource(value: string) {
  return /^(https?:\/\/|blob:|data:video\/)/i.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function readApiError(data: { error?: string }) {
  return data.error || "请求失败，请查看服务端日志。";
}

function isTransientPollStatus(status: number) {
  return status === 502 || status === 503 || status === 504;
}

function toDisplayError(error: unknown) {
  return error instanceof Error ? error.message : "请求失败，请查看服务端日志。";
}
