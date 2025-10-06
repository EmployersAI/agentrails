import { AgentRailsConfig } from "./types";
import * as path from "path";
import * as fs from "fs";

/**
 * Load AgentRails configuration from agentrails.config.ts or agentrails.config.js
 */
export async function loadConfig<TInput = any, TOutput = any>(
  configPath?: string
): Promise<AgentRailsConfig<TInput, TOutput>> {
  const defaultPaths = [
    "agentrails.config.ts",
    "agentrails.config.js",
    ".agentrails.config.ts",
    ".agentrails.config.js",
  ];

  let resolvedPath: string | undefined;

  if (configPath) {
    // Resolve the provided config path to an absolute path
    resolvedPath = path.resolve(process.cwd(), configPath);
  } else {
    // Find config file in current directory
    for (const defaultPath of defaultPaths) {
      const fullPath = path.resolve(process.cwd(), defaultPath);
      if (fs.existsSync(fullPath)) {
        resolvedPath = fullPath;
        break;
      }
    }
  }

  if (!resolvedPath) {
    throw new Error(
      `AgentRails config file not found. Please create: agentrails.config.ts`
    );
  }

  try {
    // Load the config file
    let config;
    if (resolvedPath.endsWith(".ts")) {
      // For TypeScript files, register a require hook to handle .ts files
      try {
        const ts = require("typescript");
        const Module = require("module");

        // Store original _compile method
        const originalCompile = (Module.prototype as any)._compile;

        // Override _compile for .ts files
        (Module.prototype as any)._compile = function (
          content: string,
          filename: string
        ) {
          if (filename.endsWith(".ts")) {
            // Transpile TypeScript to JavaScript
            content = ts.transpile(content, {
              target: ts.ScriptTarget.ES2020,
              module: ts.ModuleKind.CommonJS,
              esModuleInterop: true,
              allowSyntheticDefaultImports: true,
            });
          }
          return originalCompile.call(this, content, filename);
        };

        // Register .ts extension
        require.extensions[".ts"] = require.extensions[".js"];

        // Clear require cache
        delete require.cache[resolvedPath];

        // Load the TypeScript config
        config = require(resolvedPath);

        // Restore original _compile
        (Module.prototype as any)._compile = originalCompile;
      } catch (transpileError: any) {
        throw new Error(
          `Failed to load TypeScript config: ${transpileError.message}`
        );
      }
    } else {
      config = require(resolvedPath);
    }
    const loadedConfig = config.default || config;

    // Validate required fields
    if (!loadedConfig.agent) {
      throw new Error('Config must include an "agent" function');
    }

    if (!loadedConfig.llm || !loadedConfig.llm.apiKey) {
      throw new Error('Config must include "llm.apiKey" for evaluation');
    }

    // Set defaults
    const finalConfig: AgentRailsConfig<TInput, TOutput> = {
      ...loadedConfig,
      // Only set testMatch default if no inline rails are provided
      testMatch:
        loadedConfig.testMatch ||
        (!loadedConfig.rails ? ["**/*.test.yaml", "**/*.test.yml"] : undefined),
      timeout: loadedConfig.timeout || 30000,
      llm: {
        ...loadedConfig.llm,
        model:
          loadedConfig.llm.model ||
          (loadedConfig.llm.provider === "anthropic"
            ? "claude-3-5-sonnet-20241022"
            : loadedConfig.llm.provider === "google"
            ? "gemini-pro"
            : loadedConfig.llm.provider === "grok"
            ? "grok-beta"
            : "gpt-4-turbo-preview"),
        temperature: loadedConfig.llm.temperature || 0.3,
      },
      features: {
        e2eTesting: true,
        ...loadedConfig.features,
      },
    };

    return finalConfig;
  } catch (error: any) {
    throw new Error(
      `Failed to load config from ${resolvedPath}: ${error.message}`
    );
  }
}

/**
 * Validate configuration
 */
export function validateConfig<TInput = any, TOutput = any>(
  config: AgentRailsConfig<TInput, TOutput>
): void {
  if (typeof config.agent !== "function") {
    throw new Error('Config "agent" must be a function');
  }

  if (!config.llm.apiKey || typeof config.llm.apiKey !== "string") {
    throw new Error('Config "llm.apiKey" must be a non-empty string');
  }
}
