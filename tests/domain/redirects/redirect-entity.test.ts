import { describe, expect, it } from "vitest";
import { safeRedirect } from "../../../src/domain/redirects/redirect-entity.js";

const fallback = "https://auth.jaewonyang.com/";
const rule = { parentDomain: "apps.jaewonyang.com", fallback };

describe("safeRedirect", () => {
  it.each([
    [
      "https://notes.apps.jaewonyang.com/",
      "https://notes.apps.jaewonyang.com/",
    ],
    [
      "https://notes.apps.jaewonyang.com/inbox?tab=new#top",
      "https://notes.apps.jaewonyang.com/inbox?tab=new#top",
    ],
    ["https://a.b.apps.jaewonyang.com/x", "https://a.b.apps.jaewonyang.com/x"],
    ["https://notes.apps.jaewonyang.com", "https://notes.apps.jaewonyang.com/"],
    [
      "https://Notes.APPS.JaewonYang.com/Inbox",
      "https://notes.apps.jaewonyang.com/Inbox",
    ],
    [
      "HTTPS://notes.apps.jaewonyang.com/",
      "https://notes.apps.jaewonyang.com/",
    ],
    [
      "https://notes.apps.jaewonyang.com:443/",
      "https://notes.apps.jaewonyang.com/",
    ],
  ])("allows %s", (target, expected) => {
    expect(safeRedirect(target, rule)).toBe(expected);
  });

  it("matches a mixed-case parent domain", () => {
    expect(
      safeRedirect("https://notes.apps.jaewonyang.com/", {
        parentDomain: "Apps.JaewonYang.com",
        fallback,
      }),
    ).toBe("https://notes.apps.jaewonyang.com/");
  });

  it("returns the fallback when there is no target", () => {
    expect(safeRedirect(undefined, rule)).toBe(fallback);
  });

  it.each([
    ["empty", ""],
    ["http", "http://notes.apps.jaewonyang.com/"],
    ["javascript", "javascript:alert(1)//notes.apps.jaewonyang.com"],
    ["data", "data:text/html,<script>alert(1)</script>"],
    ["ftp", "ftp://notes.apps.jaewonyang.com/"],
    ["protocol-relative", "//evil.com/"],
    ["protocol-relative to an app", "//notes.apps.jaewonyang.com/"],
    ["relative path", "/dashboard"],
    ["bare relative path", "dashboard"],
    ["dot-relative path", "../dashboard"],
    ["bare parent", "https://apps.jaewonyang.com/"],
    ["empty subdomain", "https://.apps.jaewonyang.com/"],
    ["empty inner label", "https://a..apps.jaewonyang.com/"],
    ["lookalike prefix", "https://evilapps.jaewonyang.com/"],
    ["lookalike suffix", "https://notes.apps.jaewonyang.com.evil.com/"],
    ["grandparent", "https://jaewonyang.com/"],
    ["unrelated host", "https://evil.com/"],
    ["trailing dot", "https://notes.apps.jaewonyang.com./"],
    ["username", "https://user@notes.apps.jaewonyang.com/"],
    ["username and password", "https://user:pass@notes.apps.jaewonyang.com/"],
    [
      "userinfo hiding another host",
      "https://notes.apps.jaewonyang.com@evil.com/",
    ],
    [
      "backslash hiding another host",
      "https://evil.com\\@notes.apps.jaewonyang.com/",
    ],
    ["encoded slash in host", "https://evil.com%2f.apps.jaewonyang.com/"],
    ["non-default port", "https://notes.apps.jaewonyang.com:8443/"],
    ["port 80", "https://notes.apps.jaewonyang.com:80/"],
    ["IP address", "https://127.0.0.1/"],
  ])("falls back for %s", (_, target) => {
    expect(safeRedirect(target, rule)).toBe(fallback);
  });
});
