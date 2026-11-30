// This file runs first and loads the environment, then runs the seed
import dotenv from "dotenv";
import path from "node:path";

// Load environment variables from the project root
dotenv.config({ path: path.resolve(process.cwd(), "../../.env") });
dotenv.config();

// Now run the seed using require
async function run() {
  const { main } = await import("./seed.js");
  await main();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});