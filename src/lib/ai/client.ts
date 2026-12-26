import { scrubSecrets } from "@/lib/security/scrub";

export type AIProvider = "gemini" | "groq";

export interface BYOKConfig {
  provider: AIProvider;
  apiKey: string;
}

export interface AICompletionOptions {
  systemPrompt: string;
  userPrompt: string;
  provider?: AIProvider;
  model?: string;
  maxOutputTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  byok?: BYOKConfig | null;
}

export interface AICompletionResult {
  text: string;
  provider: AIProvider;
  model: string;
  redactedSecretsCount: number;
}

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";

export async function generateAICompletion(
  options: AICompletionOptions
): Promise<AICompletionResult> {
  // Always run deterministic edge secret scrubber before any LLM call
  const scrubbedUser = scrubSecrets(options.userPrompt);
  const scrubbedSystem = scrubSecrets(options.systemPrompt);
  const redactedSecretsCount =
    scrubbedUser.redactedCount + scrubbedSystem.redactedCount;

  const provider: AIProvider =
    options.byok?.provider ??
    options.provider ??
    (process.env.GEMINI_API_KEY ? "gemini" : "groq");

  if (provider === "gemini") {
    const apiKey = options.byok?.apiKey || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      throw new Error("GEMINI_API_KEY is not configured.");
    }

    const model = options.model ?? DEFAULT_GEMINI_MODEL;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      model
    )}:generateContent?key=${encodeURIComponent(apiKey)}`;

    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: scrubbedSystem.sanitized }],
        },
        contents: [
          {
            role: "user",
            parts: [{ text: scrubbedUser.sanitized }],
          },
        ],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          maxOutputTokens: options.maxOutputTokens ?? 2048,
          ...(options.jsonMode
            ? { responseMimeType: "application/json" }
            : {}),
        },
      }),
    });

    if (!response.ok) {
      const errText = await response.text();
      const err = new Error(
        `Gemini API error (${response.status}): ${errText.slice(0, 300)}`
      ) as Error & { status?: number };
      err.status = response.status;
      throw err;
    }

    const data = (await response.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
      }>;
    };

    const text =
      data.candidates?.[0]?.content?.parts
        ?.map((p) => p.text ?? "")
        .join("")
        .trim() ?? "";

    return { text, provider: "gemini", model, redactedSecretsCount };
  }

  // Groq OpenAI-compatible endpoint
  const apiKey = options.byok?.apiKey || process.env.GROQ_API_KEY;
  if (!apiKey) {
    throw new Error("GROQ_API_KEY is not configured.");
  }

  const model = options.model ?? DEFAULT_GROQ_MODEL;
  const response = await fetch(
    "https://api.groq.com/openai/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: options.temperature ?? 0.2,
        max_tokens: options.maxOutputTokens ?? 2048,
        ...(options.jsonMode
          ? { response_format: { type: "json_object" } }
          : {}),
        messages: [
          { role: "system", content: scrubbedSystem.sanitized },
          { role: "user", content: scrubbedUser.sanitized },
        ],
      }),
    }
  );

  if (!response.ok) {
    const errText = await response.text();
    const err = new Error(
      `Groq API error (${response.status}): ${errText.slice(0, 300)}`
    ) as Error & { status?: number };
    err.status = response.status;
    throw err;
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };

  const text = data.choices?.[0]?.message?.content?.trim() ?? "";
  return { text, provider: "groq", model, redactedSecretsCount };
}

/**
 * Generates a 768-dimensional embedding vector formatted for PostgreSQL halfvec(768).
 */
export async function generateEmbedding768(
  text: string,
  byokGeminiKey?: string
): Promise<number[]> {
  const apiKey = byokGeminiKey || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required for 768-dim embeddings.");
  }

  const { sanitized } = scrubSecrets(text);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/text-embedding-004:embedContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: "models/text-embedding-004",
      content: { parts: [{ text: sanitized.slice(0, 8000) }] },
      outputDimensionality: 768,
    }),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Gemini Embedding API error (${response.status}): ${errText.slice(0, 300)}`
    );
  }

  const data = (await response.json()) as {
    embedding?: { values?: number[] };
  };

  const values = data.embedding?.values;
  if (!values || values.length !== 768) {
    throw new Error("Invalid embedding response: expected 768 dimensions.");
  }

  return values;
}
