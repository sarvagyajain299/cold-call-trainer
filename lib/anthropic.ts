import Anthropic from "@anthropic-ai/sdk";

// Reads ANTHROPIC_API_KEY from the environment.
export const anthropic = new Anthropic();

export const PERSONA_MODEL = "claude-opus-5-5";

// Small, fast model for the live answer lookup during a call.
export const LIVE_MODEL = "claude-haiku-5-5";
