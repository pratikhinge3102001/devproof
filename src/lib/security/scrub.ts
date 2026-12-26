/**
 * Deterministic Edge Secret Scrubber
 *
 * Runs synchronously before ANY text is sent to an external LLM API
 * or promoted from a Private Org Pod to the Global Public Hub.
 *
 * Strips:
 * - Private keys (PEM blocks)
 * - Database connection strings (postgres, mysql, mongodb, redis, mssql)
 * - JWTs (eyJ...)
 * - Provider API keys (OpenAI, Gemini, Groq, AWS, GitHub, Resend, Stripe, Slack, Supabase)
 * - Generic .env KEY=VALUE secret assignments
 * - Internal / RFC1918 IPv4 addresses & internal corporate hostnames
 */

export interface ScrubMatch {
  category: string;
  count: number;
}

export interface ScrubResult {
  sanitized: string;
  redactedCount: number;
  matches: ScrubMatch[];
}

interface ScrubRule {
  category: string;
  pattern: RegExp;
  replacement: string | ((match: string, ...args: string[]) => string);
}

const SCRUB_RULES: ScrubRule[] = [
  {
    category: "private_key",
    pattern:
      /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
    replacement: "[REDACTED_PRIVATE_KEY]",
  },
  {
    category: "db_connection_string",
    pattern:
      /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|mssql|sqlserver):\/\/[^\s'"`<>]+/gi,
    replacement: "[REDACTED_DB_URI]",
  },
  {
    category: "jwt_token",
    pattern: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
    replacement: "[REDACTED_JWT]",
  },
  {
    category: "aws_access_key",
    pattern: /\b(?:AKIA|ASIA|AIDA|AROA)[0-9A-Z]{16}\b/g,
    replacement: "[REDACTED_AWS_KEY]",
  },
  {
    category: "github_token",
    pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,255}\b|\bgithub_pat_[A-Za-z0-9_]{22,255}\b/g,
    replacement: "[REDACTED_GITHUB_TOKEN]",
  },
  {
    category: "google_gemini_key",
    pattern: /\bAIza[0-9A-Za-z_-]{35}\b/g,
    replacement: "[REDACTED_GOOGLE_API_KEY]",
  },
  {
    category: "groq_api_key",
    pattern: /\bgsk_[A-Za-z0-9]{20,}\b/g,
    replacement: "[REDACTED_GROQ_KEY]",
  },
  {
    category: "openai_or_stripe_key",
    pattern: /\b(?:sk-(?:proj-|live-|test-)?[A-Za-z0-9_-]{20,}|rk_(?:live|test)_[A-Za-z0-9]{20,})\b/g,
    replacement: "[REDACTED_API_KEY]",
  },
  {
    category: "resend_key",
    pattern: /\bre_[A-Za-z0-9_]{20,}\b/g,
    replacement: "[REDACTED_RESEND_KEY]",
  },
  {
    category: "slack_token",
    pattern: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/g,
    replacement: "[REDACTED_SLACK_TOKEN]",
  },
  {
    category: "bearer_token",
    pattern: /\b(Authorization\s*:\s*Bearer\s+)[A-Za-z0-9._~+/=-]{16,}\b/gi,
    replacement: "$1[REDACTED_BEARER_TOKEN]",
  },
  {
    category: "env_secret_assignment",
    pattern:
      /^(\s*(?:export\s+)?[A-Z0-9_]*(?:KEY|SECRET|TOKEN|PASSWORD|PASSWD|PWD|DSN|CREDENTIAL|AUTH|PRIVATE|WEBHOOK)[A-Z0-9_]*\s*=\s*)(.+)$/gim,
    replacement: "$1[REDACTED_ENV_VALUE]",
  },
  {
    category: "internal_ip_address",
    pattern:
      /\b(?:10\.(?:\d{1,3}\.){2}\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|169\.254\.\d{1,3}\.\d{1,3})(?::\d{1,5})?\b/g,
    replacement: "[REDACTED_INTERNAL_IP]",
  },
  {
    category: "internal_hostname",
    pattern:
      /\bhttps?:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.(?:internal|corp|local|lan|intranet|private)(?::\d{1,5})?(?:\/[^\s'"`<>]*)?/gi,
    replacement: "[REDACTED_INTERNAL_URL]",
  },
];

export function scrubSecrets(input: string): ScrubResult {
  if (!input) {
    return { sanitized: "", redactedCount: 0, matches: [] };
  }

  let output = input;
  const matches: ScrubMatch[] = [];
  let redactedCount = 0;

  for (const rule of SCRUB_RULES) {
    let count = 0;
    output = output.replace(rule.pattern, (...args) => {
      count += 1;
      if (typeof rule.replacement === "function") {
        return rule.replacement(args[0], ...args.slice(1));
      }
      // Handle $1 capture group replacement cleanly
      if (rule.replacement.includes("$1") && typeof args[1] === "string") {
        return rule.replacement.replace("$1", args[1]);
      }
      return rule.replacement;
    });

    if (count > 0) {
      redactedCount += count;
      matches.push({ category: rule.category, count });
    }
  }

  return {
    sanitized: output,
    redactedCount,
    matches,
  };
}
