import {
  constants,
  createCipheriv,
  createDecipheriv,
  createHash,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
  randomUUID,
} from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export type HistoryKind = "chat" | "image" | "video";

export type HistoryStatus =
  | "success"
  | "error"
  | "submitted"
  | "processing"
  | "completed"
  | "failed"
  | "cancelled"
  | "canceled"
  | "polled";

type EncryptedHistoryEvent = {
  id: string;
  createdAt: string;
  algorithm: "aes-256-gcm+rsa-oaep-sha256";
  encryptedKey: string;
  iv: string;
  authTag: string;
  ciphertext: string;
};

export type EncryptedHistoryRecord = {
  id: string;
  kind: HistoryKind;
  model: string;
  status: HistoryStatus;
  createdAt: string;
  updatedAt: string;
  taskHash?: string;
  events: EncryptedHistoryEvent[];
};

type HistoryFile = {
  version: 1;
  records: EncryptedHistoryRecord[];
};

export type HistoryWriteInput = {
  kind: HistoryKind;
  model: string;
  status: HistoryStatus;
  taskId?: string | null;
  payload: Record<string, unknown>;
};

export type DecryptedHistoryEvent = {
  id: string;
  createdAt: string;
  payload: unknown;
};

export type DecryptedHistoryRecord = Omit<EncryptedHistoryRecord, "events"> & {
  events: DecryptedHistoryEvent[];
  decryptError?: string;
};

export type HistoryDisplayResult = {
  records: DecryptedHistoryRecord[];
  error?: string;
};

const HISTORY_PATH = path.join(process.cwd(), "data", "generation-history.json");
const PUBLIC_KEY_PATH = path.join(process.cwd(), "config", "history-public-key.pem");
const EMPTY_HISTORY: HistoryFile = { version: 1, records: [] };

let writeQueue: Promise<void> = Promise.resolve();
let cachedPublicKey: string | null = null;
let cachedPrivateKey: string | null = null;

export async function recordGenerationHistory(input: HistoryWriteInput) {
  await withHistoryWrite(async (history) => {
    const now = new Date().toISOString();
    const event = await encryptHistoryEvent(input.payload, now);

    history.records.unshift({
      id: randomUUID(),
      kind: input.kind,
      model: input.model,
      status: input.status,
      createdAt: now,
      updatedAt: now,
      taskHash: input.taskId ? hashTaskId(input.taskId) : undefined,
      events: [event],
    });
  });
}

export async function updateVideoGenerationHistory(input: HistoryWriteInput) {
  await withHistoryWrite(async (history) => {
    const now = new Date().toISOString();
    const taskHash = input.taskId ? hashTaskId(input.taskId) : undefined;
    const existing = taskHash
      ? history.records.find(
          (record) => record.kind === "video" && record.taskHash === taskHash,
        )
      : null;

    if (!existing) {
      const event = await encryptHistoryEvent(input.payload, now);
      history.records.unshift({
        id: randomUUID(),
        kind: "video",
        model: input.model,
        status: input.status,
        createdAt: now,
        updatedAt: now,
        taskHash,
        events: [event],
      });
      return;
    }

    if (
      existing.status === input.status &&
      !hasPlayableMediaSource(input.payload)
    ) {
      return;
    }

    const event = await encryptHistoryEvent(input.payload, now);
    existing.model = input.model;
    existing.status = input.status;
    existing.updatedAt = now;
    existing.events.push(event);
  });
}

export async function recordGenerationHistorySafely(input: HistoryWriteInput) {
  try {
    await recordGenerationHistory(input);
  } catch (error) {
    logGenerationHistoryError(error);
  }
}

export async function updateVideoGenerationHistorySafely(input: HistoryWriteInput) {
  try {
    await updateVideoGenerationHistory(input);
  } catch (error) {
    logGenerationHistoryError(error);
  }
}

export async function readGenerationHistoryForDisplay(): Promise<HistoryDisplayResult> {
  const history = await readHistoryFile();

  if (history.records.length === 0) {
    return { records: [] };
  }

  const privateKey = getPrivateKey();

  if (!privateKey) {
    return {
      records: history.records.map(toUndecryptedRecord),
      error: "Missing HISTORY_PRIVATE_KEY_B64 in .env, so encrypted history details cannot be shown.",
    };
  }

  const records = history.records.map((record) => {
    try {
      return {
        ...record,
        events: record.events.map((event) => ({
          id: event.id,
          createdAt: event.createdAt,
          payload: decryptHistoryEvent(event, privateKey),
        })),
      };
    } catch {
      return {
        ...toUndecryptedRecord(record),
        decryptError: "Unable to decrypt this record with the configured private key.",
      };
    }
  });

  return { records };
}

export function hashTaskId(taskId: string) {
  return createHash("sha256").update(taskId).digest("hex");
}

export function logGenerationHistoryError(error: unknown) {
  console.error("[generation-history] Failed to write encrypted history", error);
}

async function withHistoryWrite(mutator: (history: HistoryFile) => Promise<void>) {
  const nextWrite = writeQueue
    .catch(() => undefined)
    .then(async () => {
      const history = await readHistoryFile();
      await mutator(history);
      await writeHistoryFile(history);
    });

  writeQueue = nextWrite.catch(() => undefined);
  await nextWrite;
}

async function readHistoryFile(): Promise<HistoryFile> {
  try {
    const text = await readFile(HISTORY_PATH, "utf8");
    const parsed = JSON.parse(text) as Partial<HistoryFile>;

    if (parsed.version !== 1 || !Array.isArray(parsed.records)) {
      return { ...EMPTY_HISTORY, records: [] };
    }

    return {
      version: 1,
      records: parsed.records.filter(isEncryptedHistoryRecord),
    };
  } catch (error) {
    if (isNodeError(error) && error.code === "ENOENT") {
      return { ...EMPTY_HISTORY, records: [] };
    }

    throw error;
  }
}

async function writeHistoryFile(history: HistoryFile) {
  await mkdir(path.dirname(HISTORY_PATH), { recursive: true });
  const tmpPath = `${HISTORY_PATH}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, `${JSON.stringify(history, null, 2)}\n`, "utf8");
  await rename(tmpPath, HISTORY_PATH);
}

async function encryptHistoryEvent(payload: Record<string, unknown>, createdAt: string) {
  const publicKey = await getPublicKey();
  const key = randomBytes(32);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), "utf8");
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const encryptedKey = publicEncrypt(
    {
      key: publicKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    key,
  );

  return {
    id: randomUUID(),
    createdAt,
    algorithm: "aes-256-gcm+rsa-oaep-sha256" as const,
    encryptedKey: encryptedKey.toString("base64"),
    iv: iv.toString("base64"),
    authTag: authTag.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

async function getPublicKey() {
  cachedPublicKey ??= await readFile(PUBLIC_KEY_PATH, "utf8");
  return cachedPublicKey;
}

function getPrivateKey() {
  if (cachedPrivateKey) {
    return cachedPrivateKey;
  }

  const encoded = process.env.HISTORY_PRIVATE_KEY_B64?.trim();

  if (!encoded) {
    return null;
  }

  cachedPrivateKey = Buffer.from(encoded, "base64").toString("utf8");
  return cachedPrivateKey;
}

function decryptHistoryEvent(event: EncryptedHistoryEvent, privateKey: string) {
  const key = privateDecrypt(
    {
      key: privateKey,
      padding: constants.RSA_PKCS1_OAEP_PADDING,
      oaepHash: "sha256",
    },
    Buffer.from(event.encryptedKey, "base64"),
  );
  const decipher = createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(event.iv, "base64"),
  );
  decipher.setAuthTag(Buffer.from(event.authTag, "base64"));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(event.ciphertext, "base64")),
    decipher.final(),
  ]);

  return JSON.parse(plaintext.toString("utf8")) as unknown;
}

function toUndecryptedRecord(record: EncryptedHistoryRecord): DecryptedHistoryRecord {
  return {
    ...record,
    events: [],
  };
}

function isEncryptedHistoryRecord(value: unknown): value is EncryptedHistoryRecord {
  if (!isRecord(value)) {
    return false;
  }

  return (
    typeof value.id === "string" &&
    typeof value.kind === "string" &&
    typeof value.model === "string" &&
    typeof value.status === "string" &&
    typeof value.createdAt === "string" &&
    typeof value.updatedAt === "string" &&
    Array.isArray(value.events)
  );
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function hasPlayableMediaSource(value: unknown): boolean {
  if (typeof value === "string") {
    return /^(https?:\/\/|blob:|data:(?:image|video)\/)/i.test(value);
  }

  if (Array.isArray(value)) {
    return value.some(hasPlayableMediaSource);
  }

  if (!isRecord(value)) {
    return false;
  }

  for (const key of [
    "url",
    "image_url",
    "imageUrl",
    "video_url",
    "videoUrl",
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

    if (
      typeof source === "string" &&
      /^(https?:\/\/|blob:|data:(?:image|video)\/)/i.test(source)
    ) {
      return true;
    }
  }

  const b64Json =
    typeof value.b64Json === "string"
      ? value.b64Json
      : typeof value.b64_json === "string"
        ? value.b64_json
        : "";

  if (b64Json) {
    return true;
  }

  return Object.values(value).some(hasPlayableMediaSource);
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
  return error instanceof Error && "code" in error;
}
