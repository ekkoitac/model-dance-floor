import Link from "next/link";
import {
  DecryptedHistoryRecord,
  readGenerationHistoryForDisplay,
} from "@/lib/generation-history";
import styles from "../page.module.css";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export default async function HistoryPage() {
  const history = await readGenerationHistoryForDisplay();
  const groups = groupByModel(history.records);

  return (
    <main className={`${styles.page} ${styles.historyPage}`}>
      <section className={styles.hero}>
        <div>
          <p className={styles.eyebrow}>Agnes AI API</p>
          <h1>Generation History</h1>
          <p className={styles.summary}>
            Encrypted local JSON history grouped by model. Only basic metadata is stored in
            plaintext; prompts, outputs, errors, and raw responses are decrypted on this server.
          </p>
          <Link className={styles.historyLink} href="/">
            Back to generator
          </Link>
        </div>
        <dl className={styles.modelList} aria-label="History summary">
          <div>
            <dt>Records</dt>
            <dd>{history.records.length}</dd>
          </div>
          <div>
            <dt>Models</dt>
            <dd>{groups.length}</dd>
          </div>
        </dl>
      </section>

      {history.error ? (
        <p className={`${styles.error} ${styles.historyNotice}`}>{history.error}</p>
      ) : null}

      {groups.length === 0 ? (
        <section className={styles.emptyState}>
          <h2>No generation history yet</h2>
          <p>Run a chat, image, or video request to create the first encrypted record.</p>
        </section>
      ) : (
        <section className={styles.historyGroups}>
          {groups.map((group) => (
            <section className={styles.historyGroup} key={group.model}>
              <header className={styles.historyGroupHeader}>
                <h2>{group.model}</h2>
                <span>{group.records.length} records</span>
              </header>
              <div className={styles.historyList}>
                {group.records.map((record) => (
                  <HistoryRecordView key={record.id} record={record} />
                ))}
              </div>
            </section>
          ))}
        </section>
      )}
    </main>
  );
}

function HistoryRecordView({ record }: { record: DecryptedHistoryRecord }) {
  const prompt = findEventString(record, "prompt");
  const latestPayload = getLatestPayload(record);
  const latestResult = getRecordValue(latestPayload, "result");
  const error = findLatestError(record);
  const imageSource = readImageSource(latestResult);
  const videoSource = readVideoSource(latestResult);
  const content = readString(getRecordValue(latestResult, "content"));

  return (
    <article className={styles.historyCard}>
      <header className={styles.historyCardHeader}>
        <div>
          <p className={styles.resultLabel}>{record.kind}</p>
          <h3>{record.model}</h3>
        </div>
        <span className={styles.status} data-state={toStatusState(record.status)}>
          {record.status}
        </span>
      </header>

      <dl className={styles.historyMeta}>
        <div>
          <dt>Created</dt>
          <dd>{formatDate(record.createdAt)}</dd>
        </div>
        <div>
          <dt>Updated</dt>
          <dd>{formatDate(record.updatedAt)}</dd>
        </div>
      </dl>

      {record.decryptError ? <p className={styles.error}>{record.decryptError}</p> : null}
      {prompt ? (
        <section className={styles.historyDetail}>
          <h4>Prompt</h4>
          <p>{prompt}</p>
        </section>
      ) : null}
      {error ? (
        <section className={styles.historyDetail}>
          <h4>Error</h4>
          <p>{error}</p>
        </section>
      ) : null}
      {content ? (
        <section className={styles.historyDetail}>
          <h4>Response</h4>
          <p>{content}</p>
        </section>
      ) : null}
      {imageSource ? (
        <section className={styles.historyDetail}>
          <h4>Image</h4>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className={styles.generatedImage} src={imageSource} alt={prompt || record.id} />
          {imageSource.startsWith("http") ? (
            <a className={styles.outputLink} href={imageSource} target="_blank">
              Open image URL
            </a>
          ) : null}
        </section>
      ) : null}
      {videoSource ? (
        <section className={styles.historyDetail}>
          <h4>Video</h4>
          <video className={styles.generatedVideo} src={videoSource} controls />
          <a className={styles.outputLink} href={videoSource} target="_blank">
            Open video URL
          </a>
        </section>
      ) : null}
    </article>
  );
}

function groupByModel(records: DecryptedHistoryRecord[]) {
  const groups = new Map<string, DecryptedHistoryRecord[]>();

  for (const record of records) {
    const existing = groups.get(record.model) ?? [];
    existing.push(record);
    groups.set(record.model, existing);
  }

  return Array.from(groups.entries()).map(([model, modelRecords]) => ({
    model,
    records: modelRecords,
  }));
}

function getLatestPayload(record: DecryptedHistoryRecord) {
  return record.events.at(-1)?.payload ?? null;
}

function findEventString(record: DecryptedHistoryRecord, key: string) {
  for (const event of record.events) {
    const value = getRecordValue(event.payload, key);

    if (typeof value === "string" && value.trim()) {
      return value;
    }
  }

  return "";
}

function findLatestError(record: DecryptedHistoryRecord) {
  for (const event of [...record.events].reverse()) {
    const error = readString(getRecordValue(event.payload, "error"));

    if (error) {
      return error;
    }

    const result = getRecordValue(event.payload, "result");
    const resultError = readString(getRecordValue(result, "error"));

    if (resultError) {
      return resultError;
    }
  }

  return "";
}

function readImageSource(value: unknown) {
  const url = readString(getRecordValue(value, "url"));

  if (url) {
    return url;
  }

  const b64Json = readString(getRecordValue(value, "b64Json"));
  return b64Json ? `data:image/png;base64,${b64Json}` : "";
}

function readVideoSource(value: unknown) {
  return (
    readString(getRecordValue(value, "video_url")) ||
    readString(getRecordValue(value, "videoUrl")) ||
    readString(getRecordValue(value, "url")) ||
    readString(getRecordValue(value, "remixed_from_video_id"))
  );
}

function readString(value: unknown) {
  return typeof value === "string" ? value : "";
}

function getRecordValue(value: unknown, key: string) {
  return typeof value === "object" && value !== null && key in value
    ? (value as Record<string, unknown>)[key]
    : undefined;
}

function toStatusState(status: string) {
  if (status === "success" || status === "completed") {
    return "success";
  }

  if (["error", "failed", "cancelled", "canceled"].includes(status)) {
    return "error";
  }

  return "loading";
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("zh-CN", {
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
}
