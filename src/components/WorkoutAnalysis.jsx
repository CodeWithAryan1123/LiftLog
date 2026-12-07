import { useEffect, useMemo, useState } from 'react';
import { generateWorkoutAnalysis, getAIContext, getAIStatus } from '../utils/storage';
import './WorkoutAnalysis.css';

const WEIGHT_UNIT = 'kg';

function number(value, digits = 0) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return '—';
  return Number(value).toLocaleString(undefined, { maximumFractionDigits: digits });
}

function dateLabel(value) {
  if (!value) return '—';
  return new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function dataQuality(workouts) {
  if (workouts === 0 || workouts === 1) return { label: 'Limited data', tone: 'limited', detail: 'Log a few more sessions to unlock meaningful trends.' };
  if (workouts < 4) return { label: 'Developing history', tone: 'developing', detail: 'Early patterns are forming; keep logging consistently.' };
  return { label: 'Established history', tone: 'established', detail: 'Enough history is available for useful comparisons.' };
}

function trend(first, latest) {
  if (first === null || latest === null || first === undefined || latest === undefined || first === latest) return null;
  return latest > first ? 'up' : 'down';
}

function Trend({ direction }) {
  if (!direction) return null;
  return <span className={`coach-trend coach-trend-${direction}`} aria-label={direction === 'up' ? 'increasing' : 'decreasing'}>{direction === 'up' ? '↗' : '↘'}</span>;
}

function ProgressionChart({ progression }) {
  const width = 560;
  const height = 190;
  const pad = { top: 18, right: 18, bottom: 30, left: 42 };
  const values = progression.performances.map((item) => item.estimated1RM).filter((value) => Number.isFinite(value));
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min || Math.max(max * 0.1, 1);
  const points = progression.performances.map((item, index) => ({
    x: pad.left + (index / Math.max(progression.performances.length - 1, 1)) * (width - pad.left - pad.right),
    y: pad.top + ((max - item.estimated1RM) / spread) * (height - pad.top - pad.bottom),
    ...item,
  }));
  const path = points.map((point, index) => `${index ? 'L' : 'M'} ${point.x} ${point.y}`).join(' ');

  return (
    <div className="coach-chart-wrap">
      <div className="coach-chart-legend"><span><i /> Estimated 1RM ({WEIGHT_UNIT})</span><span>{progression.exercise}</span></div>
      <svg className="coach-chart" viewBox={`0 0 ${width} ${height}`} role="img" aria-label={`Estimated one-rep max progression for ${progression.exercise}`}>
        <line x1={pad.left} x2={width - pad.right} y1={height - pad.bottom} y2={height - pad.bottom} className="coach-chart-axis" />
        <line x1={pad.left} x2={pad.left} y1={pad.top} y2={height - pad.bottom} className="coach-chart-axis" />
        <text x="4" y={pad.top + 4} className="coach-chart-label">{number(max, 1)}</text>
        <text x="4" y={height - pad.bottom} className="coach-chart-label">{number(min, 1)}</text>
        <path d={path} className="coach-chart-line" />
        {points.map((point) => <circle key={`${point.date}-${point.estimated1RM}`} cx={point.x} cy={point.y} r="4" className="coach-chart-point"><title>{dateLabel(point.date)}: {number(point.estimated1RM, 1)} {WEIGHT_UNIT} estimated 1RM</title></circle>)}
      </svg>
      <div className="coach-chart-dates"><span>{dateLabel(points[0].date)}</span><span>{dateLabel(points.at(-1).date)}</span></div>
    </div>
  );
}

function MetricCard({ label, value, detail, direction }) {
  return <div className="coach-metric"><span>{label}</span><strong>{value} <Trend direction={direction} /></strong><small>{detail}</small></div>;
}

export default function WorkoutAnalysis() {
  const [context, setContext] = useState(null);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(false);
  const [contextLoading, setContextLoading] = useState(true);
  const [error, setError] = useState('');
  const [lastGenerated, setLastGenerated] = useState(null);
  const [available, setAvailable] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.allSettled([getAIStatus(), getAIContext()]).then(([status, workoutContext]) => {
      if (cancelled) return;
      if (status.status === 'fulfilled') setAvailable(status.value.available === true);
      else setError('Unable to check AI coach availability. Reload this page to try again.');
      if (workoutContext.status === 'fulfilled') setContext(workoutContext.value);
      else setError(workoutContext.reason?.message || 'Unable to load workout insights.');
      setContextLoading(false);
    });
    return () => { cancelled = true; };
  }, []);

  async function handleGenerate() {
    if (available !== true || !context?.history?.totalWorkoutDays || loading) return;
    setLoading(true);
    setError('');
    try {
      const generated = await generateWorkoutAnalysis();
      setResult(generated);
      setContext(generated.context);
      setLastGenerated(new Date());
    } catch (err) {
      setResult(null);
      setError(err.message || 'Unable to generate workout analysis.');
    } finally {
      setLoading(false);
    }
  }

  const snapshot = useMemo(() => {
    const analytics = context?.analytics;
    const summary = analytics?.allTime?.summary || {};
    const progressions = context?.exerciseProgression || [];
    const best = progressions.reduce((current, item) => Math.max(current, item.bestEstimated1RM || 0), 0);
    const chartProgression = progressions
      .filter((item) => item.performances?.length >= 2)
      .sort((a, b) => b.performances.length - a.performances.length)[0] || null;
    const quality = dataQuality(context?.history?.totalWorkoutDays || 0);
    return {
      summary,
      progressions,
      chartProgression,
      quality,
      workouts: context?.history?.totalWorkoutDays || 0,
      frequency: analytics?.allTime?.workoutFrequencyPerWeek ?? null,
      muscleGroups: analytics?.muscleGroups || [],
      best,
    };
  }, [context]);

  if (contextLoading && !context) {
    return <section className="workout-analysis-panel"><div className="coach-loading"><span className="coach-loading-dot" />Preparing your coach dashboard...</div></section>;
  }

  if (!context || snapshot.workouts === 0) {
    return (
      <section className="workout-analysis-panel" aria-labelledby="workout-analysis-title">
        <CoachHeader loading={loading} available={available} canGenerate={false} lastGenerated={lastGenerated} onGenerate={handleGenerate} />
        {available === false && <div className="workout-analysis-error" role="status">AI-generated analysis is awaiting server configuration. The project owner needs to add the provider key in Render.</div>}
        {error && <div className="workout-analysis-error" role="alert">{error}</div>}
        <div className="coach-empty"><span className="coach-empty-icon">✦</span><h3>Your coach is ready when you are</h3><p>Log your first completed workout to unlock personalized insights, trends, and next moves.</p></div>
      </section>
    );
  }

  const summaryText = result?.analysis?.summary || 'Your training data is ready for a focused read. Generate an analysis to get your personalized coaching take.';
  const maxMuscleVolume = Math.max(...snapshot.muscleGroups.map((group) => Number(group.volume)).filter(Number.isFinite), 1);
  const first = snapshot.chartProgression?.performances[0]?.estimated1RM;
  const latest = snapshot.chartProgression?.performances.at(-1)?.estimated1RM;
  const positiveObservation = `You logged ${number(snapshot.summary.sets)} valid set${snapshot.summary.sets === 1 ? '' : 's'} across ${snapshot.workouts} workout day${snapshot.workouts === 1 ? '' : 's'}—a clear baseline to build from.`;
  const improvementOpportunity = snapshot.workouts === 1
    ? 'Repeat a comparable exercise on another date before judging a strength trend.'
    : result?.analysis?.suggestions?.[0] || snapshot.quality.detail;

  return (
    <section className="workout-analysis-panel" aria-labelledby="workout-analysis-title">
      <CoachHeader loading={loading} available={available} canGenerate lastGenerated={lastGenerated} onGenerate={handleGenerate} />
      {available === false && <div className="workout-analysis-error" role="status">AI-generated analysis is awaiting server configuration. The workout metrics below remain available; the project owner needs to add the provider key in Render.</div>}
      {error && <div className="workout-analysis-error" role="alert">{error}</div>}

      <div className="coach-summary-grid">
        <div className="coach-summary-card">
          <div className="coach-card-kicker">Coach summary <span className={`coach-quality coach-quality-${snapshot.quality.tone}`}>{snapshot.quality.label}</span></div>
          <p className="coach-summary-text">{summaryText}</p>
          <div className="coach-summary-notes">
            <div><span>What’s working</span><strong>{positiveObservation}</strong></div>
            <div><span>Best opportunity</span><strong>{improvementOpportunity}</strong></div>
          </div>
        </div>
        <div className="coach-transparency-card"><span className="coach-card-kicker">Data transparency</span><strong>{snapshot.workouts} workout day{snapshot.workouts === 1 ? '' : 's'} analyzed</strong><p>{dateLabel(context.history.firstWorkoutDate)} — {dateLabel(context.history.latestWorkoutDate)}</p><small>{snapshot.quality.detail} Metrics shown below are based only on your recorded workouts.</small></div>
      </div>

      {result?.analysis && (
        <section className="coach-section" aria-label="AI coaching insights">
          <SectionHeading title="Coaching insights" detail="Generated from your recorded training history" />
          <div className="coach-insight-grid">
            <div className="coach-insight"><h4>Strength progression</h4><p>{result.analysis.strengthProgression}</p></div>
            <div className="coach-insight"><h4>Consistency</h4><p>{result.analysis.consistency}</p></div>
            <div className="coach-insight"><h4>Muscle-group balance</h4><p>{result.analysis.muscleGroups}</p></div>
          </div>
        </section>
      )}

      <section className="coach-section">
        <SectionHeading title="Performance snapshot" detail="Real metrics from your full recorded history" />
        <div className="coach-metrics">
          <MetricCard label="Estimated 1RM" value={snapshot.best ? `${number(snapshot.best, 1)} ${WEIGHT_UNIT}` : '—'} detail={`Epley estimate · entered weights are ${WEIGHT_UNIT}`} direction={trend(first, latest)} />
          <MetricCard label="Training volume" value={`${number(snapshot.summary.volume)} ${WEIGHT_UNIT}`} detail={`${number(snapshot.summary.sets)} sets · ${number(snapshot.summary.reps)} reps`} />
          <MetricCard label="Recorded workouts" value={number(snapshot.workouts)} detail="Completed training days" />
          <MetricCard label="Frequency" value={snapshot.frequency === null ? '—' : `${number(snapshot.frequency, 1)} / wk`} detail={snapshot.frequency === null ? 'Needs at least 2 workout dates' : 'Across recorded date range'} />
        </div>
      </section>

      <div className="coach-dashboard-grid">
        <section className="coach-section coach-panel">
          <SectionHeading title="Strength progression" detail="Estimated metrics, never a measured 1RM" />
          {snapshot.chartProgression ? <ProgressionChart progression={snapshot.chartProgression} /> : <div className="coach-not-enough"><strong>Trend unlocked with more sessions</strong><p>{snapshot.progressions.length ? 'You have a baseline, but not enough repeat data to draw a real progression line.' : 'Log exercises with sets to start tracking estimated strength.'}</p></div>}
          {snapshot.chartProgression && <div className="coach-progression-meta"><span>{snapshot.chartProgression.exercise}</span><strong>{number(first, 1)} → {number(latest, 1)} {WEIGHT_UNIT} <Trend direction={trend(first, latest)} /></strong></div>}
        </section>

        <section className="coach-section coach-panel">
          <SectionHeading title="Muscle-group coverage" detail="Distribution of recorded training volume" />
          <div className="coach-muscles">
            {snapshot.muscleGroups.length ? snapshot.muscleGroups.map((group) => (
              <div className="coach-muscle-row" key={group.name}><div><span>{group.name}</span><small>{number(group.totalSets)} sets · {number(group.volume)} {WEIGHT_UNIT}</small></div><div className="coach-muscle-track"><i style={{ width: `${Math.max((Number(group.volume) / maxMuscleVolume) * 100, 4)}%` }} /></div></div>
            )) : <div className="coach-not-enough"><strong>No muscle-group breakdown yet</strong><p>Body-part tags on your logged exercises will appear here.</p></div>}
          </div>
        </section>
      </div>

      <section className="coach-section">
        <SectionHeading title="Your next moves" detail={context.profile ? 'Personalized using your profile and recorded history' : 'Based on your recorded workouts alone'} />
        <div className="coach-recommendations">
          {(result?.analysis?.suggestions || [snapshot.quality.detail, 'Keep logging comparable sets so your trends become more useful.']).map((suggestion, index) => <div className="coach-recommendation" key={suggestion}><span className="coach-recommendation-index">0{index + 1}</span><div><div className="coach-recommendation-title"><strong>{index === 0 ? 'Priority move' : 'Keep building'}</strong><span>{index === 0 ? 'High relevance' : 'Good to know'}</span></div><p>{suggestion}</p><small>Based on {context.profile ? 'your profile and ' : ''}{snapshot.workouts} recorded workout day{snapshot.workouts === 1 ? '' : 's'}.</small></div></div>)}</div>
      </section>

    </section>
  );
}

function CoachHeader({ loading, available, canGenerate, lastGenerated, onGenerate }) {
  const label = loading ? 'Analyzing...' : available === false ? 'AI unavailable' : available === null ? 'Checking AI...' : 'Generate fresh analysis';
  return <div className="workout-analysis-head"><div><p className="analytics-eyebrow">Personalized insight</p><h2 id="workout-analysis-title">AI workout analysis</h2><p>Clear coaching insights from the workouts you actually logged.</p><small className="coach-last-updated">Generating sends summarized workout metrics and your saved training profile to the configured AI provider.</small>{lastGenerated && <small className="coach-last-updated">Last analyzed {lastGenerated.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small>}</div><button type="button" className="workout-analysis-button" onClick={onGenerate} disabled={loading || available !== true || !canGenerate}>{label}</button></div>;
}

function SectionHeading({ title, detail }) {
  return <div className="coach-section-heading"><div><h3>{title}</h3><p>{detail}</p></div></div>;
}
