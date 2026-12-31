/** @jest-environment node */

import { NextResponse } from "next/server";
import { addSecurityHeaders } from "@/lib/ratelimit";

describe("addSecurityHeaders CSP", () => {
  function connectSrc(): string {
    const res = addSecurityHeaders(NextResponse.next());
    const csp = res.headers.get("Content-Security-Policy") ?? "";
    return (
      csp
        .split(";")
        .map((directive) => directive.trim())
        .find((directive) => directive.startsWith("connect-src")) ?? ""
    );
  }

  it("allows the Nominatim geocode host in connect-src (B3)", () => {
    expect(connectSrc()).toContain("https://nominatim.openstreetmap.org");
  });

  it("allows the OSRM road-route host in connect-src (PR #49 fix #3)", () => {
    expect(connectSrc()).toContain("https://router.project-osrm.org");
  });

  it("still allows the other connect-src hosts", () => {
    const value = connectSrc();
    expect(value).toContain("https://api.cloudinary.com");
    expect(value).toContain("https://exchangeratesapi.io");
    expect(value).toContain("https://*.googleapis.com");
  });
});
