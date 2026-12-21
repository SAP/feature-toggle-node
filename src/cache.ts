import * as NodeCache from "node-cache";
import { Features } from "./client";

const FEATURES_KEY = "features";
// Entries expire so server-side changes (incl. revocations) propagate without a process restart
export const CACHE_TTL_SECONDS = 300;
const ftCache = new NodeCache({ stdTTL: CACHE_TTL_SECONDS });

/*
 * Example of cache structure:
 *   [features]: { features: [] }     - keep last response with all toggles
 *   [toggleName]: boolean            - evaluated toggle value, flushed whenever [features] is refreshed
 * */

export function getFeatureToggles(): Features | undefined {
  return ftCache.get(FEATURES_KEY);
}

export function setFeatureToggles(toggles: Features): void {
  ftCache.set(FEATURES_KEY, toggles);
}

// Evaluated values are only valid while [features] is live, so CACHE_TTL_SECONDS is a hard upper bound on staleness
export function getToggleByKey(key: string): boolean | undefined {
  return ftCache.has(FEATURES_KEY) ? ftCache.get(key) : undefined;
}

export function setTogglesByKey(key: string, value: boolean): void {
  ftCache.set(key, value);
}

export function flushCache(): void {
  ftCache.flushAll();
}
