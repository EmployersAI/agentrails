/**
 * AgentRails Core - Simplified architecture
 *
 * This file contains the main functionality:
 * - Test execution
 * - YAML parsing
 * - Console reporting
 * - File discovery
 */

import {
  RailCase,
  RailSuite,
  RailResult,
  RailRunResult,
  AgentRailsConfig,
  ToolCall,
} from "./types";
import { createEvaluator } from "./evaluator";
import * as yaml from "js-yaml";
import * as fs from "fs";
import * as glob from "glob";
import * as path from "path";
import chalk from "chalk";

/**
 * Parse YAML rail file into RailSuite
 */
export function parseRailFile<TInput = any>(
  filePath: string
): RailSuite<TInput> {
  try {
    const fileContents = fs.readFileSync(filePath, "utf8");
    const parsed = yaml.load(fileContents) as any;

    if (!parsed.suite || typeof parsed.suite !== "string") {
      throw new Error(
        'YAML file must have a "suite" field with the suite name'
      );
    }

    if (!parsed.rails || !Array.isArray(parsed.rails)) {
      throw new Error('YAML file must have a "rails" array');
    }

    const rails: RailCase<TInput>[] = parsed.rails.map(
      (rail: any, index: number) => {
        if (!rail.name || typeof rail.name !== "string") {
          throw new Error(`Rail at index ${index} must have a "name" field`);
        }

        if (rail.input === undefined) {
          throw new Error(`Rail "${rail.name}" must have an "input" field`);
        }

        return {
          name: rail.name,
          description: rail.description,
          input: rail.input,
          expectedBehavior: rail.expectedBehavior,
          goodResponses: rail.goodResponses,
          badResponses: rail.badResponses,
          maxTimeAllowed: rail.maxTimeAllowed,
          expectedToolCalls: rail.expectedToolCalls,
          timeout: rail.timeout, // Backward compatibility
          metadata: rail.metadata,
        };
      }
    );

    return {
      suite: parsed.suite,
      description: parsed.description,
      rails,
    };
  } catch (error: any) {
    throw new Error(`Failed to parse test file ${filePath}: ${error.message}`);
  }
}

/**
 * Extract tool calls from agent response
 */
function extractToolCalls(response: any): ToolCall[] {
  const toolCalls: ToolCall[] = [];

  if (typeof response === "string") {
    // Try to parse JSON from string response
    try {
      const parsed = JSON.parse(response);
      if (parsed.tool_calls || parsed.toolCalls) {
        const calls = parsed.tool_calls || parsed.toolCalls;
        if (Array.isArray(calls)) {
          return calls.map((call: any) => ({
            id: call.id || call.tool_call_id || "",
            type: call.type || "function",
            function: call.function
              ? {
                  name: call.function.name || "",
                  arguments: call.function.arguments || {},
                }
              : undefined,
          }));
        }
      }
    } catch {
      // Not JSON, check for tool call patterns in text
      const toolCallRegex = /tool_call[:\s]*(\w+)/gi;
      const matches = response.match(toolCallRegex);
      if (matches) {
        return matches.map((match, index) => ({
          id: `tool_${index}`,
          type: "function",
          function: {
            name: match.replace(/tool_call[:\s]*/i, ""),
            arguments: {},
          },
        }));
      }
    }
  } else if (typeof response === "object" && response !== null) {
    // Direct object response
    if (response.tool_calls || response.toolCalls) {
      const calls = response.tool_calls || response.toolCalls;
      if (Array.isArray(calls)) {
        return calls.map((call: any) => ({
          id: call.id || call.tool_call_id || "",
          type: call.type || "function",
          function: call.function
            ? {
                name: call.function.name || "",
                arguments: call.function.arguments || {},
              }
            : undefined,
        }));
      }
    }
  }

  return toolCalls;
}

/**
 * Validate tool calls against expected ones
 */
function validateToolCalls(
  actual: ToolCall[],
  expected: string[]
): {
  expected: string[];
  actual: string[];
  passed: boolean;
} {
  const actualNames = actual.map(
    (call) => call.function?.name || call.id || call.type
  );

  const expectedSet = new Set(expected);
  const actualSet = new Set(actualNames);

  const passed =
    expected.every((name) => actualSet.has(name)) &&
    actualNames.every((name) => expectedSet.has(name));

  return {
    expected,
    actual: actualNames,
    passed,
  };
}

/**
 * Find all rail files matching the pattern
 */
export function findRailFiles(testMatch: string[]): string[] {
  const files: string[] = [];

  for (const pattern of testMatch) {
    const matches = glob.sync(pattern, {
      cwd: process.cwd(),
      absolute: true,
      ignore: ["**/node_modules/**", "**/dist/**", "**/build/**"],
    });
    if (matches && matches.length > 0) {
      files.push(...matches);
    }
  }

  return [...new Set(files)]; // Remove duplicates
}

/**
 * Run a single rail case
 */
export async function runRail<TInput = any, TOutput = any>(
  railCase: RailCase<TInput>,
  agent: (input: TInput) => Promise<TOutput>,
  evaluator: any,
  timeout: number
): Promise<RailResult<TInput, TOutput>> {
  const startTime = Date.now();

  try {
    // Set timeout - prioritize maxTimeAllowed over timeout for backward compatibility
    const railTimeout = railCase.maxTimeAllowed || railCase.timeout || timeout;

    // Call the user's agent
    const agentPromise = agent(railCase.input);
    const timeoutPromise = new Promise<never>((_, reject) =>
      setTimeout(() => reject(new Error("Rail timeout")), railTimeout)
    );

    const actualResponse = (await Promise.race([
      agentPromise,
      timeoutPromise,
    ])) as TOutput;

    // Extract tool calls from response
    const toolCalls = extractToolCalls(actualResponse);

    // Validate tool calls if expected
    let toolCallValidation;
    if (railCase.expectedToolCalls && railCase.expectedToolCalls.length > 0) {
      toolCallValidation = validateToolCalls(
        toolCalls,
        railCase.expectedToolCalls
      );
    }

    // Evaluate the response using LLM
    const evaluation = await evaluator.evaluate(
      railCase.input,
      actualResponse,
      railCase.expectedBehavior,
      railCase.goodResponses,
      railCase.badResponses
    );

    const duration = Date.now() - startTime;

    // Check if tool call validation failed
    const toolCallPassed = !toolCallValidation || toolCallValidation.passed;
    const overallPassed = evaluation.passed && toolCallPassed;

    return {
      railName: railCase.name,
      passed: overallPassed,
      actualResponse,
      evaluationReasoning: evaluation.reasoning,
      duration,
      toolCalls: toolCalls.length > 0 ? toolCalls : undefined,
      toolCallValidation,
    };
  } catch (error: any) {
    const duration = Date.now() - startTime;

    return {
      railName: railCase.name,
      passed: false,
      actualResponse: null as TOutput,
      error: error.message,
      duration,
    };
  }
}

/**
 * Run a rail suite
 */
export async function runRailSuite<TInput = any, TOutput = any>(
  suite: RailSuite<TInput>,
  agent: (input: TInput) => Promise<TOutput>,
  evaluator: any,
  timeout: number
): Promise<RailRunResult<TInput, TOutput>> {
  const startTime = Date.now();
  const results: RailResult<TInput, TOutput>[] = [];

  for (const rail of suite.rails) {
    const result = await runRail(rail, agent, evaluator, timeout);
    results.push(result);
  }

  const duration = Date.now() - startTime;
  const passed = results.filter((r) => r.passed).length;
  const failed = results.length - passed;

  return {
    suiteName: suite.suite,
    totalRails: results.length,
    passed,
    failed,
    duration,
    results,
  };
}

/**
 * Run all rails (inline and/or files)
 */
export async function runAll<TInput = any, TOutput = any>(
  config: AgentRailsConfig<TInput, TOutput>
): Promise<RailRunResult<TInput, TOutput>[]> {
  const results: RailRunResult<TInput, TOutput>[] = [];
  const evaluator = createEvaluator(config);

  // Run inline rails if defined
  if (config.rails && config.rails.length > 0) {
    for (const suite of config.rails) {
      const result = await runRailSuite(
        suite,
        config.agent,
        evaluator,
        config.timeout || 30000
      );
      results.push(result);
    }
  }

  // Run file-based rails if testMatch is specified (backward compatibility)
  if (config.testMatch && config.testMatch.length > 0) {
    const railFiles = findRailFiles(config.testMatch);
    for (const file of railFiles) {
      const suite = parseRailFile(file);
      const result = await runRailSuite(
        suite,
        config.agent,
        evaluator,
        config.timeout || 30000
      );
      results.push(result);
    }
  }

  // If no rails found at all
  if (results.length === 0) {
    throw new Error(
      "No rails found. Define rails inline in config or specify testMatch patterns."
    );
  }

  return results;
}

/**
 * Console reporter for test results
 */
export class Reporter {
  private verbose: boolean;

  constructor(verbose = false) {
    this.verbose = verbose;
  }

  /**
   * Print results for all test runs
   */
  printResults(results: RailRunResult[]): void {
    console.log(""); // Empty line

    for (const result of results) {
      this.printSuiteResult(result);
    }

    this.printSummary(results);
  }

  /**
   * Print results for a single test suite
   */
  private printSuiteResult(result: RailRunResult): void {
    const suiteStatus = result.failed === 0 ? chalk.green("✓") : chalk.red("✗");
    console.log(`${suiteStatus} ${chalk.bold(result.suiteName)}`);

    for (const railResult of result.results) {
      this.printRailResult(railResult);
    }

    console.log(""); // Empty line
  }

  /**
   * Print result for a single rail
   */
  private printRailResult(result: RailResult): void {
    const status = result.passed ? chalk.green("  ✓") : chalk.red("  ✗");
    const duration = chalk.gray(`(${result.duration}ms)`);

    console.log(`${status} ${result.railName} ${duration}`);

    // Show tool call validation if present
    if (result.toolCallValidation) {
      const toolStatus = result.toolCallValidation.passed
        ? chalk.green("✓")
        : chalk.red("✗");
      console.log(
        chalk.gray(
          `    Tools: ${toolStatus} Expected: [${result.toolCallValidation.expected.join(
            ", "
          )}], Got: [${result.toolCallValidation.actual.join(", ")}]`
        )
      );
    }

    // Show tool calls if present
    if (result.toolCalls && result.toolCalls.length > 0) {
      const toolNames = result.toolCalls
        .map((tc) => tc.function?.name || tc.id || tc.type)
        .join(", ");
      console.log(chalk.blue(`    Tool Calls: ${toolNames}`));
    }

    if (!result.passed) {
      if (result.error) {
        console.log(chalk.red(`    Error: ${result.error}`));
      } else if (result.evaluationReasoning) {
        console.log(chalk.yellow(`    Reason: ${result.evaluationReasoning}`));
      }

      if (this.verbose) {
        const responseStr =
          typeof result.actualResponse === "string"
            ? result.actualResponse
            : JSON.stringify(result.actualResponse, null, 2);
        console.log(chalk.gray(`    Response: ${responseStr}`));
      }
    } else if (this.verbose && result.evaluationReasoning) {
      console.log(chalk.gray(`    ✓ ${result.evaluationReasoning}`));
    }
  }

  /**
   * Print overall summary
   */
  private printSummary(results: RailRunResult[]): void {
    const totalRails = results.reduce((sum, r) => sum + r.totalRails, 0);
    const totalPassed = results.reduce((sum, r) => sum + r.passed, 0);
    const totalFailed = results.reduce((sum, r) => sum + r.failed, 0);
    const totalDuration = results.reduce((sum, r) => sum + r.duration, 0);

    console.log(chalk.bold("Summary:"));
    console.log(`  Suites: ${results.length}`);
    console.log(
      `  Rails:  ${chalk.green(`${totalPassed} passed`)}, ${
        totalFailed > 0
          ? chalk.red(`${totalFailed} failed`)
          : `${totalFailed} failed`
      }, ${totalRails} total`
    );
    console.log(`  Time:   ${(totalDuration / 1000).toFixed(2)}s`);
    console.log("");

    if (totalFailed === 0) {
      console.log(chalk.green.bold("✓ All rails passed!"));
    } else {
      console.log(
        chalk.red.bold(
          `✗ ${totalFailed} rail${totalFailed === 1 ? "" : "s"} failed`
        )
      );
    }
  }
}
