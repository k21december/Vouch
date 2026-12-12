import { test } from "node:test";
import assert from "node:assert/strict";
import { decide, transformFor } from "./gesture.ts";

test("decide: just below 30% springs back, just above commits", () => {
    assert.equal(decide(119, 400), "none");
    assert.equal(decide(120, 400), "none"); // exactly 30% is not past it
    assert.equal(decide(121, 400), "like");
});

test("decide: negative dx passes past -30%", () => {
    assert.equal(decide(-119, 400), "none");
    assert.equal(decide(-121, 400), "pass");
    assert.equal(decide(0, 400), "none");
});

test("decide: zero or bad width never commits", () => {
    assert.equal(decide(500, 0), "none");
    assert.equal(decide(-500, 0), "none");
    assert.equal(decide(500, -10), "none");
    assert.equal(decide(500, Number.NaN), "none");
});

test("transformFor: translates and rotates with dx, rotation clamped to 15deg", () => {
    assert.equal(transformFor(0), "translateX(0px) rotate(0deg)");
    assert.equal(transformFor(100), "translateX(100px) rotate(5deg)");
    assert.equal(transformFor(-100), "translateX(-100px) rotate(-5deg)");
    assert.equal(transformFor(1000), "translateX(1000px) rotate(15deg)");
    assert.equal(transformFor(-1000), "translateX(-1000px) rotate(-15deg)");
});
