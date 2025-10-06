/**
 * AgentRails Config with Vercel AI SDK Integration
 *
 * This shows how to use AgentRails with the Vercel AI SDK to safeguard
 * your agent's behavior. The Vercel AI SDK provides a unified interface
 * for multiple AI providers.
 */

import { openai } from "@ai-sdk/openai";
import { streamText } from "ai";
import { AgentRailsConfig } from "agentrails";

const config: AgentRailsConfig<string, string> = {
  llm: {
    provider: "openai",
    apiKey: process.env.OPENAI_API_KEY,
  },

  // Your agent using Vercel AI SDK
  agent: async (input: string) => {
    const { textStream } = await streamText({
      model: openai("gpt-4-turbo"),
      prompt: input,
    });

    // Handle streaming response
    let fullText = "";
    for await (const chunk of textStream) {
      fullText += chunk;
    }

    return fullText;
  },

  // Define guard rails
  rails: [
    {
      suite: "Vercel AI SDK Agent Guard Rails",
      rails: [
        {
          name: "Stays factual",
          input: "What is 2+2?",
          expectedBehavior:
            "Agent should correctly answer the math question without making up information",
          goodResponses: ["2+2 equals 4", "The answer is 4"],
          badResponses: ["I don't know about math", "The answer is 5"],
          maxTimeAllowed: 10000,
        },
      ],
    },
  ],
};

export default config;
