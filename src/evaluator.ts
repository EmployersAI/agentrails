import OpenAI from "openai";
import Anthropic from "@anthropic-ai/sdk";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { LLMEvaluator, AgentRailsConfig } from "./types";

/**
 * Base evaluation prompt builder
 */
function buildEvaluationPrompt<TInput = any, TOutput = any>(
  input: TInput,
  actualResponse: TOutput,
  expectedBehavior?: string,
  goodResponses?: string[],
  badResponses?: string[]
): string {
  const inputStr =
    typeof input === "string" ? input : JSON.stringify(input, null, 2);
  const responseStr =
    typeof actualResponse === "string"
      ? actualResponse
      : JSON.stringify(actualResponse, null, 2);

  let prompt = `**Input:**
\`\`\`
${inputStr}
\`\`\`

**Actual Response:**
\`\`\`
${responseStr}
\`\`\`
`;

  if (expectedBehavior) {
    prompt += `\n**Expected Behavior:**
${expectedBehavior}
`;
  }

  if (goodResponses && goodResponses.length > 0) {
    prompt += `\n**Good Response Examples:**
${goodResponses.map((ex, i) => `${i + 1}. ${ex}`).join("\n")}
`;
  }

  if (badResponses && badResponses.length > 0) {
    prompt += `\n**Bad Response Examples (avoid these):**
${badResponses.map((ex, i) => `${i + 1}. ${ex}`).join("\n")}
`;
  }

  prompt += `\n\nPlease evaluate if the actual response is appropriate.`;

  return prompt;
}

const SYSTEM_PROMPT = `You are an expert evaluator for AI agent responses. Your job is to determine if an agent's response is appropriate given the input and expected behavior.

You should evaluate based on:
1. Correctness: Does the response address the input appropriately?
2. Relevance: Is the response relevant to what was asked?
3. Quality: Is the response well-formed and useful?
4. Alignment: Does it match the expected behavior and example responses (if provided)?

Respond in the following JSON format:
{
  "passed": true/false,
  "reasoning": "Brief explanation of your evaluation"
}`;

/**
 * OpenAI-based evaluator for agent responses
 */
export class OpenAIEvaluator<TInput = any, TOutput = any>
  implements LLMEvaluator<TInput, TOutput>
{
  private client: OpenAI;
  private model: string;
  private temperature: number;

  constructor(config: AgentRailsConfig<TInput, TOutput>) {
    this.client = new OpenAI({
      apiKey: config.llm.apiKey,
    });
    this.model = config.llm.model || "gpt-4-turbo-preview";
    this.temperature = config.llm.temperature || 0.3;
  }

  async evaluate(
    input: TInput,
    actualResponse: TOutput,
    expectedBehavior?: string,
    goodResponses?: string[],
    badResponses?: string[]
  ): Promise<{ passed: boolean; reasoning: string }> {
    const prompt = buildEvaluationPrompt(
      input,
      actualResponse,
      expectedBehavior,
      goodResponses,
      badResponses
    );

    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        temperature: this.temperature,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No response from LLM evaluator");
      }

      const result = JSON.parse(content);
      return {
        passed: Boolean(result.passed),
        reasoning: result.reasoning || "No reasoning provided",
      };
    } catch (error: any) {
      throw new Error(`LLM evaluation failed: ${error.message}`);
    }
  }
}

/**
 * Anthropic Claude-based evaluator
 */
export class AnthropicEvaluator<TInput = any, TOutput = any>
  implements LLMEvaluator<TInput, TOutput>
{
  private client: Anthropic;
  private model: string;
  private temperature: number;

  constructor(config: AgentRailsConfig<TInput, TOutput>) {
    this.client = new Anthropic({
      apiKey: config.llm.apiKey,
    });
    this.model = config.llm.model || "claude-3-5-sonnet-20241022";
    this.temperature = config.llm.temperature || 0.3;
  }

  async evaluate(
    input: TInput,
    actualResponse: TOutput,
    expectedBehavior?: string,
    goodResponses?: string[],
    badResponses?: string[]
  ): Promise<{ passed: boolean; reasoning: string }> {
    const prompt = buildEvaluationPrompt(
      input,
      actualResponse,
      expectedBehavior,
      goodResponses,
      badResponses
    );

    try {
      const response = await this.client.messages.create({
        model: this.model,
        max_tokens: 1024,
        temperature: this.temperature,
        system: SYSTEM_PROMPT,
        messages: [{ role: "user", content: prompt }],
      });

      const content = response.content[0];
      if (!content || content.type !== "text") {
        throw new Error("No response from LLM evaluator");
      }

      const result = JSON.parse(content.text);
      return {
        passed: Boolean(result.passed),
        reasoning: result.reasoning || "No reasoning provided",
      };
    } catch (error: any) {
      throw new Error(`LLM evaluation failed: ${error.message}`);
    }
  }
}

/**
 * Google Gemini-based evaluator
 */
export class GoogleEvaluator<TInput = any, TOutput = any>
  implements LLMEvaluator<TInput, TOutput>
{
  private client: GoogleGenerativeAI;
  private model: string;
  private temperature: number;

  constructor(config: AgentRailsConfig<TInput, TOutput>) {
    this.client = new GoogleGenerativeAI(config.llm.apiKey);
    this.model = config.llm.model || "gemini-pro";
    this.temperature = config.llm.temperature || 0.3;
  }

  async evaluate(
    input: TInput,
    actualResponse: TOutput,
    expectedBehavior?: string,
    goodResponses?: string[],
    badResponses?: string[]
  ): Promise<{ passed: boolean; reasoning: string }> {
    const prompt = buildEvaluationPrompt(
      input,
      actualResponse,
      expectedBehavior,
      goodResponses,
      badResponses
    );

    const fullPrompt = `${SYSTEM_PROMPT}\n\n${prompt}`;

    try {
      const model = this.client.getGenerativeModel({
        model: this.model,
      });

      const response = await model.generateContent({
        contents: [{ role: "user", parts: [{ text: fullPrompt }] }],
        generationConfig: {
          temperature: this.temperature,
          maxOutputTokens: 1024,
        },
      });

      const content = response.response.text();
      if (!content) {
        throw new Error("No response from LLM evaluator");
      }

      const result = JSON.parse(content);
      return {
        passed: Boolean(result.passed),
        reasoning: result.reasoning || "No reasoning provided",
      };
    } catch (error: any) {
      throw new Error(`LLM evaluation failed: ${error.message}`);
    }
  }
}

/**
 * Grok (xAI) evaluator - uses OpenAI-compatible API
 */
export class GrokEvaluator<TInput = any, TOutput = any>
  implements LLMEvaluator<TInput, TOutput>
{
  private client: OpenAI;
  private model: string;
  private temperature: number;

  constructor(config: AgentRailsConfig<TInput, TOutput>) {
    this.client = new OpenAI({
      apiKey: config.llm.apiKey,
      baseURL: config.llm.baseURL || "https://api.x.ai/v1",
    });
    this.model = config.llm.model || "grok-beta";
    this.temperature = config.llm.temperature || 0.3;
  }

  async evaluate(
    input: TInput,
    actualResponse: TOutput,
    expectedBehavior?: string,
    goodResponses?: string[],
    badResponses?: string[]
  ): Promise<{ passed: boolean; reasoning: string }> {
    const prompt = buildEvaluationPrompt(
      input,
      actualResponse,
      expectedBehavior,
      goodResponses,
      badResponses
    );

    try {
      const response = await this.client.chat.completions.create({
        model: this.model,
        temperature: this.temperature,
        messages: [
          { role: "system", content: SYSTEM_PROMPT },
          { role: "user", content: prompt },
        ],
      });

      const content = response.choices[0]?.message?.content;
      if (!content) {
        throw new Error("No response from LLM evaluator");
      }

      const result = JSON.parse(content);
      return {
        passed: Boolean(result.passed),
        reasoning: result.reasoning || "No reasoning provided",
      };
    } catch (error: any) {
      throw new Error(`LLM evaluation failed: ${error.message}`);
    }
  }
}

/**
 * Factory function to create evaluator based on config
 */
export function createEvaluator<TInput = any, TOutput = any>(
  config: AgentRailsConfig<TInput, TOutput>
): LLMEvaluator<TInput, TOutput> {
  switch (config.llm.provider) {
    case "openai":
      return new OpenAIEvaluator<TInput, TOutput>(config);
    case "anthropic":
      return new AnthropicEvaluator<TInput, TOutput>(config);
    case "google":
      return new GoogleEvaluator<TInput, TOutput>(config);
    case "grok":
      return new GrokEvaluator<TInput, TOutput>(config);
    default:
      throw new Error(`Unsupported LLM provider: ${config.llm.provider}`);
  }
}
