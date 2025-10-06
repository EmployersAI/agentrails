#!/usr/bin/env node

import { Command } from "commander";
import { loadConfig } from "./config";
import { runAll, Reporter } from "./core";
import chalk from "chalk";

const program = new Command();

program
  .name("agentrails")
  .description("Safeguard your AI agents - keep them grounded and on the rails")
  .version("0.3.5")
  .option("-c, --config <path>", "Path to config file")
  .option("-v, --verbose", "Verbose output")
  .action(async (options) => {
    try {
      console.log(
        chalk.cyan.bold("AgentRails") + " - Keep Your Agents On Track\n"
      );

      // Load configuration
      const config = await loadConfig(options.config);

      // Run rails
      console.log("Running rails...");
      const results = await runAll(config);

      // Report results
      const reporter = new Reporter(options.verbose);
      reporter.printResults(results);

      // Exit with appropriate code
      const hasFailures = results.some((r) => r.failed > 0);
      process.exit(hasFailures ? 1 : 0);
    } catch (error: any) {
      console.error(chalk.red("Error:"), error.message);
      process.exit(1);
    }
  });

program.parse();
