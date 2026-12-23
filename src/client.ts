import * as Cache from "./cache";
import { requestFeatureToggles } from "./request";
import { isToggleEnabled } from "./strategies";
import { log } from "./logger";

export interface Parameters {
  environments: string[]; // apps
  infrastructures: string[]; //iaass
  landscapes: string[]; // regions
  subaccounts: string[];
  users: string[];
  wss: string[];
  tenantids: string[];
}

export interface Features {
  features: Toggle[];
}

export interface Toggle extends Parameters {
  name: string;
  description: string;
  disabled: boolean;
  strategies: boolean;
}

let inFlightRequest: Promise<Features | undefined> | undefined;

export async function requestTogglesAndSaveNewCache(): Promise<Features | undefined> {
  const toggles = await requestFeatureToggles();
  if (toggles?.features?.length) {
    Cache.flushCache();
    Cache.setFeatureToggles(toggles);
    log("Feature toggle cache updated");
  }
  return toggles;
}

/*
 * Returns cached toggles; on cache miss fetches them once,
 * sharing a single in-flight request between concurrent callers.
 * Failed / empty responses are never cached.
 * */
async function getFeatureToggles(): Promise<Features | undefined> {
  const toggles = Cache.getFeatureToggles();
  if (toggles) {
    return toggles;
  }

  if (!inFlightRequest) {
    inFlightRequest = requestTogglesAndSaveNewCache().finally(() => {
      inFlightRequest = undefined;
    });
  }
  return inFlightRequest;
}

/*
 * Returns boolean value from cache by toggle name.
 * If not cached, takes all toggles (from cache or server), evaluates the toggle and caches the result.
 * */
export async function findToggleAndReturnState(ftName: string): Promise<boolean> {
  const toggleFromCache = Cache.getToggleByKey(ftName);
  if (toggleFromCache !== undefined) {
    return toggleFromCache;
  }

  const toggles = await getFeatureToggles();
  const toggle = toggles?.features?.find((t) => t.name === ftName);
  if (!toggle) {
    return false;
  }

  const isEnabled = isToggleEnabled(toggle);
  Cache.setTogglesByKey(toggle.name, isEnabled);
  return isEnabled;
}
