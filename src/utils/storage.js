import { API_BASE } from './api';
import { getToken } from '../context/AuthContext';

const WORKOUT_API = `${API_BASE}/api/workouts`;
const ANALYTICS_API = `${API_BASE}/api/analytics`;
const AI_ANALYSIS_API = `${API_BASE}/api/ai-analysis`;
const AI_CONTEXT_API = `${API_BASE}/api/ai-context`;
const requestCache = new Map();
const draftQueue = new Map();

function headers() {
  const h = { 'Content-Type': 'application/json' };
  const token = getToken();
  if (token) h.Authorization = `Bearer ${token}`;
  return h;
}

async function fetchJson(url, options = {}) {
  const requestHeaders = { ...headers(), ...(options.headers || {}) };
  const isCacheable = requestHeaders.Authorization && (!options.method || options.method === 'GET');
  const key = JSON.stringify([url, requestHeaders.Authorization]);
  if (isCacheable && requestCache.has(key)) return requestCache.get(key);

  const request = fetch(url, {
    ...options,
    credentials: 'include',
    headers: requestHeaders,
  }).then(async (res) => {
    if (!res.ok) {
      let message = 'Request failed';
      try {
        const data = await res.json();
        message = data.error || message;
      } catch {
        try {
          const text = await res.text();
          if (text) message = text;
        } catch {
          // Keep the default message when the response body is unreadable.
        }
      }
      const error = new Error(message);
      error.status = res.status;
      throw error;
    }
    return res.json();
  });

  if (isCacheable) {
    requestCache.set(key, request);
    // Cache only in-flight requests. Persisting user-scoped responses could
    // show stale data after logout and a subsequent login as another user.
    const release = () => {
      if (requestCache.get(key) === request) requestCache.delete(key);
    };
    request.then(release, release);
  }
  return request;
}

function invalidateWorkoutCache() {
  for (const url of requestCache.keys()) {
    if (url.includes('/api/workouts')) requestCache.delete(url);
  }
}

export function getWorkoutBootstrap(date) {
  const today = new Date(`${date}T00:00:00`);
  const month = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  return fetchJson(
    `${WORKOUT_API}/bootstrap?date=${encodeURIComponent(date)}&month=${encodeURIComponent(month)}`
  );
}

export function getWorkoutForDate(date) {
  return fetchJson(`${WORKOUT_API}/${date}`);
}

export function getWorkoutDraft(date, exerciseName) {
  return fetchJson(
    `${WORKOUT_API}/drafts/${encodeURIComponent(date)}/${encodeURIComponent(exerciseName)}`
  );
}

export function saveWorkoutDraft(date, exerciseName, draft) {
  return queueDraftRequest(date, exerciseName, 'PUT', { draft });
}

export function clearWorkoutDraft(date, exerciseName) {
  return queueDraftRequest(date, exerciseName, 'DELETE');
}

function queueDraftRequest(date, exerciseName, method, body) {
  const url = `${WORKOUT_API}/drafts/${encodeURIComponent(date)}/${encodeURIComponent(exerciseName)}`;
  const key = JSON.stringify([getToken(), url]);
  const previous = draftQueue.get(key) || Promise.resolve();
  const request = previous.catch(() => {}).then(() => fetchJson(url, {
    method,
    ...(body && { body: JSON.stringify(body) }),
  }));
  draftQueue.set(key, request);
  request.finally(() => {
    if (draftQueue.get(key) === request) draftQueue.delete(key);
  }).catch(() => {});
  return request;
}

export async function addSetToExercise(date, exerciseName, bodyPart, newSet) {
  return mutateSet(date, {
    action: 'add',
    exercise: exerciseName,
    bodyPart,
    set: newSet,
  });
}

export async function removeSet(date, exerciseName, setIndex) {
  const current = await getWorkoutForDate(date);
  const entry = current.find((exercise) => exercise.exercise === exerciseName);
  if (!entry) return current;
  return mutateSet(date, {
    action: 'remove',
    exercise: exerciseName,
    setIndex,
    expectedSet: entry.sets[setIndex],
  });
}

export async function updateSet(date, exerciseName, setIndex, updatedFields) {
  const current = await getWorkoutForDate(date);
  const entry = current.find((exercise) => exercise.exercise === exerciseName);
  if (!entry || !entry.sets[setIndex]) return current;
  return mutateSet(date, {
    action: 'update',
    exercise: exerciseName,
    setIndex,
    expectedSet: entry.sets[setIndex],
    set: { ...entry.sets[setIndex], ...updatedFields },
  });
}

function mutateSet(date, mutation) {
  invalidateWorkoutCache();
  const operationId = crypto.randomUUID();
  const url = `${WORKOUT_API}/${date}/sets`;
  const options = {
    method: 'POST',
    body: JSON.stringify({ ...mutation, operationId }),
  };
  return fetchJson(url, options).catch((error) => {
    // An unknown network outcome can be retried safely with the same ID.
    if (error.status) throw error;
    return fetchJson(url, options);
  });
}

export function getWorkoutDates(month) {
  const query = month ? `?month=${encodeURIComponent(month)}` : '';
  return fetchJson(`${WORKOUT_API}/dates${query}`);
}

export function getAllPRs() {
  return fetchJson(`${WORKOUT_API}/prs`);
}

export function getWorkoutAnalytics(range = 'month') {
  return fetchJson(`${ANALYTICS_API}?range=${encodeURIComponent(range)}`);
}

export function generateWorkoutAnalysis() {
  return fetchJson(AI_ANALYSIS_API, { method: 'POST' });
}

export function getAIContext() {
  return fetchJson(AI_CONTEXT_API);
}
