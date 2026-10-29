/** URLs may contain bearer credentials; response bodies may contain links or PII. */
export function requestLogPath(path: string): string {
  return path
    .replace(/(\/api\/(?:payment-requests\/public|works-orders\/sign|invitations\/token)\/)[^/]+/g, "$1[redacted]")
    .replace(/(\/api\/auth\/verify-email\/)[^/]+/g, "$1[redacted]")
    .replace(/(\/(?:api\/)?(?:invite|invitations|portal|payment-request|works-order)\/)[^/]+/g, "$1[redacted]");
}
