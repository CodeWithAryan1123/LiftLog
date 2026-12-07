const DEFAULT_MODEL = 'gpt-4o-mini';
const DEFAULT_BASE_URL = 'https://api.openai.com/v1';

function providerConfig(env = process.env) {
  return {
    apiKey: env.OPENAI_API_KEY,
    model: env.OPENAI_MODEL || DEFAULT_MODEL,
    baseUrl: (env.OPENAI_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, ''),
  };
}

export function isAnalysisConfigured(env = process.env) {
  return Boolean(typeof env.OPENAI_API_KEY === 'string' && env.OPENAI_API_KEY.trim());
}

function analysisInput(context) {
  const profile = context.profile
    ? Object.fromEntries(
        Object.entries({
          primaryGoal: context.profile.primaryGoal,
          experienceLevel: context.profile.experienceLevel,
          preferredWorkoutSplit: context.profile.preferredWorkoutSplit,
          trainingDaysPerWeek: context.profile.trainingDaysPerWeek,
          trainingGoals: context.profile.trainingGoals,
        }).filter(([, value]) => value !== undefined && value !== null)
      )
    : null;

  return {
    history: {
      totalWorkoutDays: context.history.totalWorkoutDays,
      firstWorkoutDate: context.history.firstWorkoutDate,
      latestWorkoutDate: context.history.latestWorkoutDate,
    },
    analytics: {
      allTime: context.analytics.allTime,
      muscleGroups: context.analytics.muscleGroups.slice(0, 12),
    },
    exerciseProgression: context.exerciseProgression
      .slice()
      .sort((a, b) => (b.latestDate || '').localeCompare(a.latestDate || ''))
      .slice(0, 12)
      .map((item) => ({
        exercise: item.exercise,
        bodyPart: item.bodyPart,
        firstDate: item.firstDate,
        latestDate: item.latestDate,
        bestEstimated1RM: item.bestEstimated1RM,
        progressionPercent: item.progressionPercent,
        performances: item.performances.slice(-8).map((performance) => ({
          date: performance.date,
          sets: performance.sets,
          volume: performance.volume,
          estimated1RM: performance.estimated1RM,
        })),
      })),
    profile,
  };
}

const SYSTEM_PROMPT = `You are LiftLog's friendly workout analysis assistant. Sound like a supportive Gen Z fitness coach: casual, upbeat, direct, and easy to skim. Use simple language and occasional natural phrases like "solid work", "you're building momentum", or "time to level up", but do not overuse slang, emojis, or forced jokes.

Interpret only the supplied, precomputed workout metrics. Do not recalculate metrics,
invent workouts, PRs, measurements, dates, or progress. If the history is limited,
say so clearly and keep conclusions cautious. Do not give medical advice.

Return valid JSON only, with exactly these string fields:
summary, strengthProgression, consistency, muscleGroups, suggestions.
Keep every string to 1 or 2 short sentences and no more than 35 words.
The suggestions field must be an array of 2 or 3 concise practical strings, each no more than 15 words.
Lead with the useful takeaway instead of repeating the section title. Avoid long explanations, filler, formal report language, and phrases like "the data indicates".
Each observation must be grounded in the supplied records.`;

function parseAnalysis(content) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch {
    const error = new Error('The analysis provider returned an invalid response.');
    error.code = 'AI_INVALID_RESPONSE';
    throw error;
  }

  const required = ['summary', 'strengthProgression', 'consistency', 'muscleGroups'];
  if (
    !parsed
    || typeof parsed !== 'object'
    || required.some((field) => typeof parsed[field] !== 'string' || !parsed[field].trim())
    || !Array.isArray(parsed.suggestions)
    || parsed.suggestions.length < 2
    || parsed.suggestions.length > 3
    || parsed.suggestions.some((suggestion) => typeof suggestion !== 'string' || !suggestion.trim())
  ) {
    const error = new Error('The analysis provider returned an incomplete response.');
    error.code = 'AI_INVALID_RESPONSE';
    throw error;
  }

  return {
    summary: parsed.summary.trim(),
    strengthProgression: parsed.strengthProgression.trim(),
    consistency: parsed.consistency.trim(),
    muscleGroups: parsed.muscleGroups.trim(),
    suggestions: parsed.suggestions.map((suggestion) => suggestion.trim()),
  };
}

export function hasSufficientHistory(context) {
  return Boolean(context?.history?.totalWorkoutDays);
}

export async function generateWorkoutAnalysis(context, {
  fetchImpl = fetch,
  env = process.env,
  timeoutMs = 20_000,
} = {}) {
  const config = providerConfig(env);
  if (!isAnalysisConfigured(env)) {
    const error = new Error('AI coach is not configured yet. Ask the project owner to enable it.');
    error.code = 'AI_NOT_CONFIGURED';
    throw error;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetchImpl(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`,
      },
      body: JSON.stringify({
        model: config.model,
        temperature: 0.2,
        max_tokens: 500,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          {
            role: 'user',
            content: JSON.stringify(analysisInput(context)),
          },
        ],
      }),
    });
  } catch (cause) {
    const error = new Error(controller.signal.aborted
      ? 'The AI analysis service took too long. Please try again.'
      : 'The AI analysis service is unavailable. Please try again later.');
    error.code = 'AI_PROVIDER_ERROR';
    error.cause = cause;
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let providerError;
    try {
      providerError = (await response.json())?.error;
    } catch {
      // A provider may return a non-JSON error page.
    }
    const quotaCodes = new Set([
      'insufficient_quota',
      'credit_balance_exhausted',
      'organization_usage_limit_exceeded',
      'organization_spend_limit_exceeded',
      'project_spend_limit_exceeded',
      'api_key_spend_limit_exceeded',
    ]);
    const quotaExceeded = response.status === 429
      && (quotaCodes.has(providerError?.code) || providerError?.type === 'insufficient_quota');
    const error = new Error(
      response.status === 401 || response.status === 403
        ? 'The AI provider rejected the server key. Ask the project owner to check its configuration.'
        : quotaExceeded
          ? 'OpenAI API credits or a usage limit are blocking analysis. Check API billing, balance, and project limits.'
        : response.status === 429
          ? 'The AI provider is temporarily rate limited. Please try again shortly.'
          : 'The AI analysis service is unavailable. Please try again later.'
    );
    error.code = response.status === 401 || response.status === 403
      ? 'AI_PROVIDER_AUTH'
      : quotaExceeded ? 'AI_QUOTA_EXCEEDED'
        : response.status === 429 ? 'AI_RATE_LIMITED' : 'AI_PROVIDER_ERROR';
    error.status = response.status;
    throw error;
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    const error = new Error('The AI analysis service returned an invalid response.');
    error.code = 'AI_INVALID_RESPONSE';
    throw error;
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string') {
    const error = new Error('The AI analysis service returned no analysis.');
    error.code = 'AI_INVALID_RESPONSE';
    throw error;
  }

  return parseAnalysis(content);
}

export { analysisInput, parseAnalysis };
