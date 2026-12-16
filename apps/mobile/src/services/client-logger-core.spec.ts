import {
  createClientErrorReporter,
  resolveClientLogsEnabled,
  sanitizeClientUrl,
} from "./client-logger-core";

describe("client-logger-core", () => {
  it("resolves activation flag correctly across dev and prod", () => {
    expect(resolveClientLogsEnabled(undefined, false)).toBe(false);
    expect(resolveClientLogsEnabled(undefined, true)).toBe(true);
    expect(resolveClientLogsEnabled("true", false)).toBe(true);
    expect(resolveClientLogsEnabled("false", true)).toBe(false);
    expect(resolveClientLogsEnabled("0", true)).toBe(false);
    expect(resolveClientLogsEnabled("1", false)).toBe(true);
  });

  it("redacts sensitive query parameters from URLs while keeping operational params", () => {
    const sanitized = sanitizeClientUrl(
      "https://app.harucookies.com/orders/new?mode=waste&token=abc&apiKey=secret&pin=1234"
    );
    expect(sanitized).toContain("mode=waste");
    expect(sanitized).not.toContain("abc");
    expect(sanitized).not.toContain("secret");
    expect(sanitized).not.toContain("1234");
    expect(sanitized).toContain("REDACTED");
  });

  it("does not send anything when disabled", () => {
    const sendBeacon = jest.fn(() => true);
    const reporter = createClientErrorReporter({
      isEnabled: () => false,
      getEndpoint: () => "http://localhost:3000/api/client-logs",
      sendBeacon,
    });

    expect(reporter.reportClientError(new Error("boom"))).toBe(false);
    expect(sendBeacon).not.toHaveBeenCalled();
  });

  it("deduplicates identical errors within the 1-minute window", () => {
    let clock = 1_000_000;
    const sendBeacon = jest.fn(() => true);
    const reporter = createClientErrorReporter({
      isEnabled: () => true,
      getEndpoint: () => "http://localhost:3000/api/client-logs",
      now: () => clock,
      getCurrentUrl: () => "https://app.harucookies.com/stock",
      getUserAgent: () => "TestAgent/1.0",
      sendBeacon,
    });

    expect(reporter.reportClientError(new Error("Render failed"))).toBe(true);
    expect(reporter.reportClientError(new Error("Render failed"))).toBe(false);
    expect(sendBeacon).toHaveBeenCalledTimes(1);

    // After 60 seconds, the same error may be reported again
    clock += 60_001;
    expect(reporter.reportClientError(new Error("Render failed"))).toBe(true);
    expect(sendBeacon).toHaveBeenCalledTimes(2);
  });

  it("enforces max 10 distinct errors per minute per session", () => {
    let clock = 2_000_000;
    const sendBeacon = jest.fn(() => true);
    const reporter = createClientErrorReporter({
      isEnabled: () => true,
      getEndpoint: () => "http://localhost:3000/api/client-logs",
      maxErrorsPerMinute: 10,
      now: () => clock,
      getCurrentUrl: () => "https://app.harucookies.com/",
      sendBeacon,
    });

    for (let i = 0; i < 12; i += 1) {
      const sent = reporter.reportClientError(new Error(`Distinct error #${i}`));
      expect(sent).toBe(i < 10);
    }
    expect(sendBeacon).toHaveBeenCalledTimes(10);

    clock += 60_001;
    expect(reporter.reportClientError(new Error("After window"))).toBe(true);
    expect(sendBeacon).toHaveBeenCalledTimes(11);
  });

  it("falls back to fetch with keepalive=true when sendBeacon returns false", () => {
    const sendBeacon = jest.fn(() => false);
    const fetchFn = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>(
      async () => ({ ok: true } as Response)
    );

    const reporter = createClientErrorReporter({
      isEnabled: () => true,
      getEndpoint: () => "https://api.harucookies.com/api/client-logs",
      getCurrentUrl: () => "https://app.harucookies.com/orders",
      getUserAgent: () => "Pixel7",
      sendBeacon,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    expect(
      reporter.reportClientError(new Error("Unhandled failure"), {
        componentStack: "\n    at OrderBoard",
      })
    ).toBe(true);

    expect(sendBeacon).toHaveBeenCalledTimes(1);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [endpoint, init] = fetchFn.mock.calls[0];
    expect(endpoint).toBe("https://api.harucookies.com/api/client-logs");
    expect(init?.method).toBe("POST");
    expect(init?.keepalive).toBe(true);

    const parsed = JSON.parse(String(init?.body));
    expect(parsed).toMatchObject({
      message: "Unhandled failure",
      url: "https://app.harucookies.com/orders",
      userAgent: "Pixel7",
    });
    expect(parsed.stack).toContain("OrderBoard");
  });

  it("clamps oversized payloads below 4 KB and avoids recursive client-logs errors", () => {
    const fetchFn = jest.fn<Promise<Response>, [RequestInfo | URL, RequestInit?]>(
      async () => ({ ok: true } as Response)
    );
    const reporter = createClientErrorReporter({
      isEnabled: () => true,
      getEndpoint: () => "http://localhost:3000/api/client-logs",
      sendBeacon: undefined,
      fetchFn: fetchFn as unknown as typeof fetch,
    });

    // Recursive protection
    expect(
      reporter.reportClientError(new Error("Failed POST /api/client-logs"))
    ).toBe(false);
    expect(fetchFn).not.toHaveBeenCalled();

    // Giant payload clamping
    const hugeError = new Error("M".repeat(2000));
    hugeError.stack = "S".repeat(10000);
    expect(reporter.reportClientError(hugeError)).toBe(true);

    const [, init] = fetchFn.mock.calls[0];
    expect(Buffer.byteLength(String(init?.body), "utf8")).toBeLessThanOrEqual(
      3900
    );
  });
});
