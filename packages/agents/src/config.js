function required(env, name) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Missing required AI configuration: ${name}`);
  return value;
}

const REQUIRED_AI_VARIABLES = [
  "LLM_URL",
  "LLM_API_KEY",
  "LLM_MODEL",
  "EMBEDDING_MODEL",
  "AZURE_OPENAI_API_KEY",
  "AZURE_OPENAI_ENDPOINT",
  "AZURE_OPENAI_API_VERSION",
  "AZURE_OPENAI_DEPLOYMENT_NAME",
];

/** Names (never values) of the AI variables still empty in .env, for the health check. */
export function missingAiConfiguration(env = process.env) {
  return REQUIRED_AI_VARIABLES.filter((name) => {
    if (name === "LLM_URL") return !env.LLM_URL?.trim() && !env.LLM_BASE_URL?.trim();
    return !env[name]?.trim();
  });
}

export function getAiConfig(env = process.env) {
  const embeddingDimensions = Number(env.EMBEDDING_DIMENSIONS || 512);
  const azureMaxTokens = Number(env.AZURE_OPENAI_MAX_TOKENS || 16384);
  if (!Number.isInteger(embeddingDimensions) || embeddingDimensions <= 0) {
    throw new Error("EMBEDDING_DIMENSIONS must be a positive integer");
  }
  if (!Number.isInteger(azureMaxTokens) || azureMaxTokens <= 0) {
    throw new Error("AZURE_OPENAI_MAX_TOKENS must be a positive integer");
  }

  return {
    reasoning: {
      baseUrl: required(env, env.LLM_URL ? "LLM_URL" : "LLM_BASE_URL"),
      apiKey: required(env, "LLM_API_KEY"),
      model: required(env, "LLM_MODEL"),
    },
    embeddings: {
      model: required(env, "EMBEDDING_MODEL"),
      dimensions: embeddingDimensions,
    },
    extractor: {
      apiKey: required(env, "AZURE_OPENAI_API_KEY"),
      endpoint: required(env, "AZURE_OPENAI_ENDPOINT"),
      apiVersion: required(env, "AZURE_OPENAI_API_VERSION"),
      deployment: required(env, "AZURE_OPENAI_DEPLOYMENT_NAME"),
      maxTokens: azureMaxTokens,
    },
  };
}
