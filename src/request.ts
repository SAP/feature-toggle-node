import * as http from "http";
import * as https from "https";
import { log, logError } from "./logger";
import { Features, Toggle } from "./client";
import { TARGET_FIELDS } from "./strategies";

const ENV_FTM_HOST = "FTM_HOST";
// ft-manager listens on plain HTTP only; in-cluster traffic is encrypted by the Istio mesh (mTLS).
// Set FTM_HOST to an https:// URL when the server is reached outside the mesh.
const DEFAULT_SERVER_ENDPOINT = "http://ft-manager.feature-toggle.svc.cluster.local";
const API_ENDPOINT = "/v1/features";
export const REQUEST_TIMEOUT_MS = 5000;
export const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;

const TRUSTED_PLAIN_HTTP_HOSTS = /(\.svc\.cluster\.local|^localhost|^127\.0\.0\.1|^\[::1\])$/;

export function getEndpoint(): URL {
  const host = process.env[ENV_FTM_HOST] || DEFAULT_SERVER_ENDPOINT;
  const url = new URL(host.replace(/\/+$/, "") + API_ENDPOINT);

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`${ENV_FTM_HOST} must use http or https, got "${url.protocol}"`);
  }
  if (url.username || url.password || url.search || url.hash) {
    throw new Error(`${ENV_FTM_HOST} must not contain credentials, query or fragment`);
  }
  if (url.protocol === "http:" && !TRUSTED_PLAIN_HTTP_HOSTS.test(url.hostname)) {
    logError(`[WARN] Feature toggles fetched over plain HTTP from non-cluster host "${url.hostname}"; use https`);
  }
  return url;
}

function makeRequest(url: URL): Promise<Buffer> {
  const client = url.protocol === "https:" ? https : http;

  return new Promise((resolve, reject) => {
    const req = client.get(url, (res) => {
      log("Get Toggles from server with Status Code: " + res.statusCode);

      const status = res.statusCode ?? 0;
      if (status < 200 || status > 299) {
        res.resume();
        reject(new Error(`Feature toggle server responded with status ${status}`));
        return;
      }

      const data: Buffer[] = [];
      let size = 0;
      res.on("data", (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_RESPONSE_BYTES) {
          req.destroy(new Error(`Feature toggle response exceeds ${MAX_RESPONSE_BYTES} bytes`));
          return;
        }
        data.push(chunk);
      });
      res.on("end", () => resolve(Buffer.concat(data)));
      res.on("error", reject);
    });

    // Total deadline (connect + full body), not a socket idle timeout
    const deadline = setTimeout(() => req.destroy(new Error(`Feature toggle request timed out after ${REQUEST_TIMEOUT_MS}ms`)), REQUEST_TIMEOUT_MS);
    req.on("close", () => clearTimeout(deadline));
    req.on("error", reject);
  });
}

function isStringArray(value: unknown): boolean {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function isValidToggle(value: unknown): value is Toggle {
  if (!value || typeof value !== "object") {
    return false;
  }
  const toggle = value as Record<string, unknown>;
  return typeof toggle.name === "string" && toggle.name.length > 0 && typeof toggle.disabled === "boolean" && typeof toggle.strategies === "boolean" && TARGET_FIELDS.every((field) => toggle[field] == undefined || isStringArray(toggle[field]));
}

export function parseFeatures(body: string): Features | undefined {
  const raw = JSON.parse(body) as { features?: unknown } | null;
  if (!raw || !Array.isArray(raw.features)) {
    throw new Error("Feature toggle response has no features array");
  }

  const features = raw.features.filter(isValidToggle);
  const dropped = raw.features.length - features.length;
  if (dropped) {
    logError(`[WARN] Ignored ${dropped} malformed feature toggle record(s)`);
  }
  return { features };
}

/*
 * requestFeatureToggles never throws; returns undefined on any failure (feature treated as disabled)
 * */
export async function requestFeatureToggles(): Promise<Features | undefined> {
  try {
    const body = await makeRequest(getEndpoint());
    return parseFeatures(body.toString());
  } catch (e: unknown) {
    logError(`[ERROR] Failed to fetch feature toggles: ${e instanceof Error ? e.message : "unknown error"}`);
    return undefined;
  }
}
