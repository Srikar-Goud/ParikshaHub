import { test, expect } from "vitest";
import request from "supertest";
import { app, errors, token } from "../packages/core/runtime.js";
import { applications } from "../services/applications/index.js";
applications();
app.use(errors);
test("denies candidate impersonation and administrative access", async () => {
  for (const path of ["/applications", "/application/other"]) {
    const result = await request(app)
      .get(path)
      .set("Authorization", "Bearer " + token("me", "candidate"));
    expect(result.status).toBe(403);
  }
  await request(app).post("/callback").send({}).expect(403);
  await request(app).get("/applications").expect(401);
});
