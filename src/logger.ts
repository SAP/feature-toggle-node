export const SHOW_LOG_ENV = "SHOW_LOG";

function sanitize(logMessage: string): string {
  return logMessage.replace(/\n|\r/g, "");
}

// Debug logging, enabled by SHOW_LOG
export function log(logMessage: string): void {
  const showLog = process.env[SHOW_LOG_ENV];
  if (showLog) {
    console.log(`[Feature Toggle] ${sanitize(logMessage)}`);
  }
}

// Errors and security-relevant warnings are always emitted; never pass personal data here
export function logError(logMessage: string): void {
  console.error(`[Feature Toggle] ${sanitize(logMessage)}`);
}
