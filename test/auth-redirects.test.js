import test from "node:test";
import assert from "node:assert/strict";
import { authRedirects } from "../src/services/authRedirects.js";

test("hosted sign-in, confirmation and recovery always use fixed canonical destinations", () => {
  for (const url of [
    "https://airoboticsjob.com/signup?next=https://example.org",
    "https://airoboticsjob.com/login#fragment",
    "https://preview.netlify.app/admin",
    "https://localhost.example.org/",
  ]) {
    assert.deepEqual(authRedirects(new URL(url)), {
      dashboard: "https://airoboticsjob.com/dashboard",
      recovery: "https://airoboticsjob.com/login",
    });
  }
});

test("loopback callbacks keep the local protocol and port", () => {
  for (const origin of ["http://localhost:5173", "http://127.0.0.1:5173", "https://[::1]:4173"]) {
    assert.deepEqual(authRedirects(new URL(origin + "/signup")), {
      dashboard: origin + "/dashboard",
      recovery: origin + "/login",
    });
  }
});
