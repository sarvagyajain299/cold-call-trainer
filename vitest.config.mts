import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, ".") } },
  test: {
    include: ["lib/**/*.test.ts"],
    // Tests get their own empty database in memory, never the real trainer.db. The keys are dummies.
    env: {
      TRAINER_DB_PATH: ":memory:",
      ANTHROPIC_API_KEY: "test",
      DEEPGRAM_API_KEY: "test",
      GEMINI_API_KEY: "test",
      ELEVENLABS_API_KEY: "test",
    },
  },
});
