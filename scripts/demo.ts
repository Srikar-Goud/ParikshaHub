import { db, sign } from "../packages/core/runtime.js";
import { scryptSync } from "node:crypto";
for (const role of ["candidate", "admin", "hub"]) {
  const email = role + "@demo.test";
  const password = sign("demo:" + role).slice(0, 16);
  if (process.argv.includes("--show")) console.log(email, password);
  else if (role === "candidate") {
    const salt = sign("candidate-salt").slice(0, 32);
    const hash = salt + ":" + scryptSync(password, salt, 64).toString("hex");
    await db.account.upsert({
      where: { email },
      create: {
        id: "11111111-1111-4111-8111-111111111111",
        email,
        hash,
        name: "Demo Candidate",
        dob: "1998-08-15",
      },
      update: {},
    });
  }
}
