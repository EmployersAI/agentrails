/**
 * AgentRails - Safeguard Your AI Agents
 *
 * Keep your agents grounded and on the rails with automated testing
 * and LLM-based validation.
 *
 * Main exports for programmatic usage
 */

export * from "./types";
export { loadConfig, validateConfig } from "./config";
export { createEvaluator } from "./evaluator";
export { runAll, Reporter, parseRailFile, runRail, runRailSuite } from "./core";
// Backward compatibility
export {
  parseRailFile as parseTestFile,
  runRail as runTest,
  runRailSuite as runSuite,
} from "./core";

// Re-export for convenience
export {
  AgentRailsConfig,
  RailSuite,
  RailCase,
  RailResult,
  RailRunResult,
  LLMProvider,
  LLMConfig,
  AgentFunction,
  LLMEvaluator,
  ToolCall,
  // Backward compatibility
  TestSuite,
  TestCase,
  TestResult,
  TestRunResult,
} from "./types";
