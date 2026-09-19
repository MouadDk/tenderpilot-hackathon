import assert from "node:assert/strict";
import test from "node:test";
import { describeFailure, userFailure } from "../src/failures.js";

test("a broken PDF is permanent and explained in French", () => {
  const error = Object.assign(new Error("Invalid PDF structure."), { name: "InvalidPDFException" });
  const failure = describeFailure(error);
  assert.equal(failure.permanent, true);
  assert.match(failure.message, /endommagé ou n'est pas un PDF valide/);
});

test("a password-protected PDF is permanent", () => {
  const failure = describeFailure(Object.assign(new Error("No password given"), { name: "PasswordException" }));
  assert.equal(failure.permanent, true);
  assert.match(failure.message, /mot de passe/);
});

test("a database password error is not mistaken for a protected PDF", () => {
  const failure = describeFailure(new Error('password authentication failed for user "tenderpilot"'));
  assert.doesNotMatch(failure.message, /PDF est protégé/);
});

test("an unreachable AI service is temporary: retrying can help", () => {
  const failure = describeFailure(Object.assign(new Error("Connection error."), { name: "APIConnectionError" }));
  assert.equal(failure.permanent, false);
  assert.match(failure.message, /service d'IA est injoignable/);
  assert.match(failure.message, /étapes terminées sont conservées/);
});

test("a refused key is permanent, a rate limit is temporary", () => {
  assert.equal(describeFailure(Object.assign(new Error("Unauthorized"), { status: 401 })).permanent, true);
  assert.equal(describeFailure(Object.assign(new Error("Too many requests"), { status: 429 })).permanent, false);
});

test("a missing .env variable names the variable", () => {
  const failure = describeFailure(new Error("Missing required AI configuration: LLM_API_KEY"));
  assert.equal(failure.permanent, true);
  assert.match(failure.message, /LLM_API_KEY/);
});

test("messages written for the user are kept as they are", () => {
  assert.deepEqual(describeFailure(userFailure("Les 2 pages sont illisibles.")), { message: "Les 2 pages sont illisibles.", permanent: true });
});

test("the missing AI variables are listed by name, never by value", async () => {
  const { missingAiConfiguration } = await import("../src/config.js");
  assert.deepEqual(missingAiConfiguration({}), [
    "LLM_URL", "LLM_API_KEY", "LLM_MODEL", "EMBEDDING_MODEL",
    "AZURE_OPENAI_API_KEY", "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_API_VERSION", "AZURE_OPENAI_DEPLOYMENT_NAME",
  ]);
  const full = {
    LLM_BASE_URL: "https://example.test/v1", LLM_API_KEY: "k", LLM_MODEL: "gpt-5.5", EMBEDDING_MODEL: "e",
    AZURE_OPENAI_API_KEY: "k", AZURE_OPENAI_ENDPOINT: "https://example.test", AZURE_OPENAI_API_VERSION: "v", AZURE_OPENAI_DEPLOYMENT_NAME: "gpt-4.1",
  };
  assert.deepEqual(missingAiConfiguration(full), []);
  assert.deepEqual(missingAiConfiguration({ ...full, LLM_API_KEY: "  " }), ["LLM_API_KEY"]);
});

test("a response cut by the token cap is explained and retried", () => {
  const error = Object.assign(new Error("Could not parse response content as the length limit was reached"), { name: "LengthFinishReasonError" });
  const failure = describeFailure(error);
  assert.equal(failure.permanent, false);
  assert.match(failure.message, /limite de longueur/);
});

test("the contradiction search cap follows the size of the tender", async () => {
  const { consistencyTokenCap } = await import("../src/model-clients.js");
  assert.equal(consistencyTokenCap(37), 8000);
  assert.equal(consistencyTokenCap(290), 15600);
  assert.ok(consistencyTokenCap(290) >= 2 * 6583, "twice the consumption measured on the 80-page CPS");
  assert.equal(consistencyTokenCap(2000), 32000);
});
