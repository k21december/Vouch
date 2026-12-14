import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { homeForRole, safeNext } from "./safeNext.ts";

describe("safeNext", () => {
    it("keeps same-origin relative paths with query and hash", () => {
        assert.equal(safeNext("/onboarding"), "/onboarding");
        assert.equal(safeNext("/matches/abc?tab=chat#end"), "/matches/abc?tab=chat#end");
        assert.equal(safeNext("/a/../reset-password"), "/reset-password");
    });

    for (const bad of [
        "//evil.com",
        "//evil.com/path",
        "/\\evil.com",
        "/\\/evil.com",
        "\\\\evil.com",
        "/\t/evil.com",
        "/\n/evil.com",
        "https://evil.com",
        "http://localhost:3100/onboarding",
        "javascript:alert(1)",
        "JavaScript:alert(1)",
        "data:text/html,hi",
        "evil.com",
        "onboarding",
        "",
    ]) {
        it(`rejects ${JSON.stringify(bad)}`, () => assert.equal(safeNext(bad), null));
    }

    it("rejects non-strings", () => {
        assert.equal(safeNext(undefined), null);
        assert.equal(safeNext(null), null);
        assert.equal(safeNext(["/onboarding"]), null);
    });
});

describe("homeForRole", () => {
    it("routes by role and sends role-less users to onboarding", () => {
        assert.equal(homeForRole("candidate"), "/candidate");
        assert.equal(homeForRole("referrer"), "/referrer");
        assert.equal(homeForRole(null), "/onboarding");
        assert.equal(homeForRole("admin"), "/onboarding");
    });
});
