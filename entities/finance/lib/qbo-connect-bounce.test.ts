import { describe, expect, it } from "vitest";
import { qboConnectBounce } from "./qbo";

// AIO's reconnect from the Admin (the app host) came back to the marketing host, where
// the state cookie did not exist, and was dropped without a word (2026-12-04).
// The connect route now starts the flow on the host Intuit returns to.
const CALLBACK = "https://www.example.com/api/qbo/callback";

describe("qboConnectBounce", () => {
  it("sends a connect started on another host to the callback's host", () => {
    expect(qboConnectBounce("https://app.example.com", "aio", CALLBACK)).toBe("https://www.example.com/api/qbo/connect?entity=aio");
  });

  it("stays put when the flow already starts on the callback's host", () => {
    expect(qboConnectBounce("https://www.example.com", "edge8", CALLBACK)).toBeNull();
  });

  it("stays put when the redirect URI is unset or unreadable", () => {
    expect(qboConnectBounce("https://app.example.com", "aio", "")).toBeNull();
    expect(qboConnectBounce("https://app.example.com", "aio", "not a url")).toBeNull();
  });
});
