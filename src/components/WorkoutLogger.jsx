import { useState, useEffect, useRef } from 'react';
import {
  addSetToExercise,
  updateSet,
  removeSet,
  getAllPRs,
  getWorkoutDraft,
  saveWorkoutDraft,
  clearWorkoutDraft,
} from '../utils/storage';
import './WorkoutLogger.css';

const KG_TO_LB = 2.20462;

export default function WorkoutLogger({
  exerciseName,
  bodyPart,
  selectedDate,
  dayWorkouts,
  onClose,
  onUpdate,
}) {
  const [weight, setWeight] = useState('');
  const [reps, setReps] = useState('');
  const [isDropSet, setIsDropSet] = useState(false);
  const [dropStages, setDropStages] = useState([
    { weight: '', reps: '' },
    { weight: '', reps: '' },
  ]);
  const [addingDropToSetIndex, setAddingDropToSetIndex] = useState(null);
  const [inlineDropWeight, setInlineDropWeight] = useState('');
  const [inlineDropReps, setInlineDropReps] = useState('');
  const [weightUnit, setWeightUnit] = useState('kg');
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [currentPR, setCurrentPR] = useState(null);
  const [error, setError] = useState('');
  const [editingSetIndex, setEditingSetIndex] = useState(null);
  const [editWeight, setEditWeight] = useState('');
  const [editReps, setEditReps] = useState('');
  const [editDropStages, setEditDropStages] = useState([]);
  const draftReady = useRef(false);

  const exerciseEntry = dayWorkouts?.find((e) => e.exercise === exerciseName);
  const sets = exerciseEntry?.sets || [];

  // Fetch PRs
  useEffect(() => {
    let active = true;
    setError('');
    getAllPRs()
      .then((prs) => {
        if (active) {
          setCurrentPR(prs[exerciseName] || null);
        }
      })
      .catch((err) => {
        console.error(err);
        if (active) {
          setError(err.message || 'Unable to load PR information');
        }
      });
    return () => {
      active = false;
    };
  }, [exerciseName, dayWorkouts]);

  useEffect(() => {
    let active = true;
    draftReady.current = false;
    setDraftLoaded(false);
    getWorkoutDraft(selectedDate, exerciseName)
      .then((draft) => {
        if (!active) return;
        if (draft) {
          setWeightUnit(draft.weightUnit === 'lbs' ? 'lbs' : 'kg');
          setWeight(draft.weight || '');
          setReps(draft.reps || '');
          setIsDropSet(Boolean(draft.isDropSet));
          if (Array.isArray(draft.dropStages) && draft.dropStages.length > 0) {
            setDropStages(draft.dropStages);
          }
          setInlineDropWeight(draft.inlineDropWeight || '');
          setInlineDropReps(draft.inlineDropReps || '');
        }
        draftReady.current = true;
        setDraftLoaded(true);
      })
      .catch((err) => {
        console.error(err);
        if (active) {
          draftReady.current = true;
          setDraftLoaded(true);
          setError(err.message || 'Unable to load unfinished workout');
        }
      });
    return () => {
      active = false;
    };
  }, [selectedDate, exerciseName]);

  function currentDraft() {
    const hasDraft = weight !== ''
      || reps !== ''
      || isDropSet
      || dropStages.some((stage) => stage.weight !== '' || stage.reps !== '')
      || inlineDropWeight !== ''
      || inlineDropReps !== '';
    return hasDraft ? {
      weight,
      reps,
      weightUnit,
      isDropSet,
      dropStages,
      inlineDropWeight,
      inlineDropReps,
    } : null;
  }

  async function handleClose() {
    if (saving || closing) return;
    if (!draftLoaded) {
      onClose();
      return;
    }
    setClosing(true);
    try {
      const draft = currentDraft();
      if (draft) await saveWorkoutDraft(selectedDate, exerciseName, draft);
      else await clearWorkoutDraft(selectedDate, exerciseName);
      onClose();
    } catch (err) {
      setError(err.message || 'Unable to save unfinished workout');
      setClosing(false);
    }
  }

  useEffect(() => {
    if (!draftReady.current) return undefined;
    const draft = currentDraft();
    const timeoutId = window.setTimeout(() => {
      const operation = draft
        ? saveWorkoutDraft(selectedDate, exerciseName, draft)
        : clearWorkoutDraft(selectedDate, exerciseName);
      operation.catch((err) => {
        console.error(err);
        setError(err.message || 'Unable to save unfinished workout');
      });
    }, 500);
    return () => window.clearTimeout(timeoutId);
  }, [
    selectedDate,
    exerciseName,
    weight,
    reps,
    weightUnit,
    isDropSet,
    dropStages,
    inlineDropWeight,
    inlineDropReps,
  ]);

  function handleAddDropStage() {
    setDropStages((prev) => [...prev, { weight: '', reps: '' }]);
  }

  function handleRemoveDropStage(index) {
    if (dropStages.length <= 1) return;
    setDropStages((prev) => prev.filter((_, i) => i !== index));
  }

  function handleStageChange(index, field, value) {
    setDropStages((prev) =>
      prev.map((s, i) => (i === index ? { ...s, [field]: value } : s))
    );
  }

  function convertToKg(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return weightUnit === 'lbs' ? numeric / KG_TO_LB : numeric;
  }

  function convertFromKg(value) {
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return 0;
    return weightUnit === 'lbs' ? numeric * KG_TO_LB : numeric;
  }

  function formatWeight(value) {
    const converted = convertFromKg(value);
    const rounded = Math.round(converted * 100) / 100;
    return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2).replace(/\.?0+$/, '');
  }

  function convertDraftValue(value, toUnit) {
    if (value === '') return '';
    const numeric = Number(value);
    if (!Number.isFinite(numeric)) return value;
    const converted = toUnit === 'lbs' ? numeric * KG_TO_LB : numeric / KG_TO_LB;
    const rounded = Math.round(converted * 100) / 100;
    return String(rounded);
  }

  function handleWeightUnitChange(nextUnit) {
    if (nextUnit === weightUnit) return;
    setWeight((prev) => convertDraftValue(prev, nextUnit));
    setInlineDropWeight((prev) => convertDraftValue(prev, nextUnit));
    setDropStages((prev) =>
      prev.map((stage) => ({ ...stage, weight: convertDraftValue(stage.weight, nextUnit) }))
    );
    setWeightUnit(nextUnit);
  }

  async function handleAddSet(e) {
    e.preventDefault();
    if (saving) return;

    if (isDropSet) {
      const validDrops = dropStages
        .filter((s) => s.weight !== '' && s.reps !== '')
        .map((s) => ({ weight: convertToKg(s.weight), reps: Number(s.reps) }));

      if (validDrops.length === 0) return;

      setSaving(true);
      setError('');

      try {
        const maxWeight = Math.max(...validDrops.map((d) => d.weight));
        const totalReps = validDrops.reduce((sum, d) => sum + d.reps, 0);
        const bestDrop = validDrops.reduce((best, drop) => (
          !best
            || drop.weight > best.weight
            || (drop.weight === best.weight && drop.reps > best.reps)
            ? drop
            : best
        ), null);

        const newSet = {
          weight: maxWeight,
          reps: totalReps,
          isDropSet: true,
          drops: validDrops,
        };

        const updated = await addSetToExercise(selectedDate, exerciseName, bodyPart, newSet);
        const isNewPR = !currentPR
          || bestDrop.weight > currentPR.weight
          || (bestDrop.weight === currentPR.weight && bestDrop.reps > currentPR.reps);

        // Reset
        setDropStages([
          { weight: '', reps: '' },
          { weight: '', reps: '' },
        ]);
        setIsDropSet(false);
        clearWorkoutDraft(selectedDate, exerciseName).catch((err) => {
          console.error(err);
        });
        onUpdate(updated, isNewPR);
      } catch (err) {
        console.error(err);
        setError(err.message || 'Unable to save workout');
      } finally {
        setSaving(false);
      }
    } else {
      if (!weight || !reps) return;

      setSaving(true);
      setError('');

      try {
        const newSet = {
          weight: convertToKg(weight),
          reps: Number(reps),
          isDropSet: false,
        };
        const updated = await addSetToExercise(selectedDate, exerciseName, bodyPart, newSet);
        const isNewPR = !currentPR
          || newSet.weight > currentPR.weight
          || (newSet.weight === currentPR.weight && newSet.reps > currentPR.reps);

        setWeight('');
        setReps('');
        clearWorkoutDraft(selectedDate, exerciseName).catch((err) => {
          console.error(err);
        });
        onUpdate(updated, isNewPR);
      } catch (err) {
        console.error(err);
        setError(err.message || 'Unable to save workout');
      } finally {
        setSaving(false);
      }
    }
  }

  function startEditingSet(index) {
    const target = sets[index];
    if (!target) return;
    setEditingSetIndex(index);
    setEditWeight(formatWeight(target.weight));
    setEditReps(String(target.reps));
    setEditDropStages(
      target.drops?.length
        ? target.drops.map((drop) => ({
            weight: formatWeight(drop.weight),
            reps: String(drop.reps),
          }))
        : [{ weight: formatWeight(target.weight), reps: String(target.reps) }]
    );
    setError('');
  }

  function cancelEditingSet() {
    setEditingSetIndex(null);
    setEditWeight('');
    setEditReps('');
    setEditDropStages([]);
  }

  function handleEditDropStageChange(index, field, value) {
    setEditDropStages((prev) => prev.map((stage, stageIndex) => (
      stageIndex === index ? { ...stage, [field]: value } : stage
    )));
  }

  async function handleSaveSetEdit(index) {
    if (saving || !editWeight || !editReps) return;
    const target = sets[index];
    if (!target) return;
    if (!Number.isFinite(Number(editWeight)) || Number(editWeight) < 0
      || !Number.isFinite(Number(editReps)) || Number(editReps) <= 0) {
      setError('Weight and reps must be valid values.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const isDrop = Boolean(target.isDropSet);
      const drops = isDrop
        ? editDropStages
          .filter((stage) => stage.weight !== '' && stage.reps !== '')
          .map((stage) => ({ weight: convertToKg(stage.weight), reps: Number(stage.reps) }))
        : undefined;
      if (isDrop && (!drops || drops.length === 0)) {
        throw new Error('At least one valid drop stage is required.');
      }
      if (isDrop && drops.some((drop) => !Number.isFinite(drop.weight) || drop.weight < 0
        || !Number.isFinite(drop.reps) || drop.reps <= 0)) {
        throw new Error('Drop stage weight and reps must be valid values.');
      }
      const updatedFields = isDrop
        ? {
            weight: Math.max(...drops.map((drop) => drop.weight)),
            reps: drops.reduce((total, drop) => total + drop.reps, 0),
            drops,
          }
        : {
            weight: convertToKg(editWeight),
            reps: Number(editReps),
          };
      const updated = await updateSet(selectedDate, exerciseName, index, updatedFields, target);
      cancelEditingSet();
      onUpdate(updated, false);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Unable to edit set');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleDropSet(index) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const targetSet = sets[index];
      if (!targetSet) throw new Error('Set is no longer available. Reload the day and try again.');
      const willBeDrop = !targetSet.isDropSet;
      const updatedFields = {
        isDropSet: willBeDrop,
        drops: willBeDrop ? targetSet.drops : undefined,
      };
      if (willBeDrop && (!targetSet.drops || targetSet.drops.length === 0)) {
        updatedFields.drops = [{ weight: targetSet.weight, reps: targetSet.reps }];
      }
      const updated = await updateSet(selectedDate, exerciseName, index, updatedFields, targetSet);
      onUpdate(updated, false);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Unable to update set');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveSet(index) {
    if (saving) return;
    const target = sets[index];
    if (!target) return;
    setSaving(true);
    setError('');
    try {
      const updated = await removeSet(selectedDate, exerciseName, index, target);
      onUpdate(updated, false);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Unable to remove set');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveInlineDrop(setIndex) {
    if (!inlineDropWeight || !inlineDropReps || saving) return;
    setSaving(true);
    setError('');
    try {
      const target = sets[setIndex];
      if (!target) throw new Error('Set is no longer available. Reload the day and try again.');
      const existingDrops =
        target.drops && target.drops.length > 0
          ? [...target.drops]
          : [{ weight: target.weight, reps: target.reps }];

      const nextDrops = [
        ...existingDrops,
        { weight: convertToKg(inlineDropWeight), reps: Number(inlineDropReps) },
      ];
      const maxWeight = Math.max(...nextDrops.map((d) => d.weight));
      const totalSetReps = nextDrops.reduce((sum, d) => sum + d.reps, 0);

      const updated = await updateSet(selectedDate, exerciseName, setIndex, {
        isDropSet: true,
        weight: maxWeight,
        reps: totalSetReps,
        drops: nextDrops,
      }, target);

      setAddingDropToSetIndex(null);
      setInlineDropWeight('');
      setInlineDropReps('');
      onUpdate(updated, false);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Unable to add drop to set');
    } finally {
      setSaving(false);
    }
  }

  async function handleRemoveDropFromSet(setIndex, dropIndex) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const target = sets[setIndex];
      if (!target) throw new Error('Set is no longer available. Reload the day and try again.');
      if (!target.drops || target.drops.length <= 1) return;
      const nextDrops = target.drops.filter((_, i) => i !== dropIndex);
      const maxWeight = Math.max(...nextDrops.map((d) => d.weight));
      const totalSetReps = nextDrops.reduce((sum, d) => sum + d.reps, 0);

      const updated = await updateSet(selectedDate, exerciseName, setIndex, {
        weight: maxWeight,
        reps: totalSetReps,
        drops: nextDrops,
      }, target);
      onUpdate(updated, false);
    } catch (err) {
      console.error(err);
      setError(err.message || 'Unable to remove drop');
    } finally {
      setSaving(false);
    }
  }

  // Format date nicely
  const dateObj = new Date(selectedDate + 'T00:00:00');
  const dateLabel = dateObj.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });

  const validDropCount = dropStages.filter((s) => s.weight !== '' && s.reps !== '').length;

  return (
    <div className="wl-overlay" onClick={handleClose}>
      <div className="wl-modal" onClick={(e) => e.stopPropagation()}>

        <div className="wl-top-bar">
          <button className="wl-close" onClick={handleClose} disabled={closing || saving} aria-label="Close workout logger">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
          <span className="wl-top-label">{bodyPart}</span>
          <div style={{ width: 32 }} />
        </div>

        <div className="wl-body">
          <h3 className="wl-exercise-name">{exerciseName}</h3>
          <span className="wl-date">{dateLabel}</span>

          {error && (
            <div className="wl-error" role="alert">
              {error}
            </div>
          )}

          {currentPR && (
            <div className="wl-pr-row">
              <span className="wl-pr-icon">🏆</span>
              <span className="wl-pr-text">PR: <strong>{formatWeight(currentPR.weight)} {weightUnit}</strong> × {currentPR.reps} reps</span>
            </div>
          )}

          {sets.length > 0 && (
            <div className="wl-sets">
              <div className="wl-sets-head">
                <span className="wl-sh-set">SET</span>
                <span className="wl-sh-type">TYPE</span>
                <span className="wl-sh-val">WEIGHT</span>
                <span className="wl-sh-val">REPS</span>
                <span className="wl-sh-act"></span>
              </div>
              {sets.map((set, i) => {
                const isDrop = Boolean(set.isDropSet);
                const dropsList = set.drops && set.drops.length > 0
                  ? set.drops
                  : isDrop
                  ? [{ weight: set.weight, reps: set.reps }]
                  : null;

                return (
                  <div
                    key={i}
                    className={`wl-row ${isDrop ? 'wl-row-dropset' : ''} ${currentPR && set.weight >= currentPR.weight ? 'wl-row-pr' : ''}`}
                  >
                    {editingSetIndex === i ? (
                      <div className="wl-inline-add-box wl-edit-set-box">
                        <span className="wl-inline-add-title">Edit Set {i + 1}:</span>
                        <div className="wl-inline-add-inputs">
                          <input
                            type="number"
                            aria-label="Edited weight"
                            value={editWeight}
                            onChange={(e) => setEditWeight(e.target.value)}
                            min="0"
                            step="0.5"
                          />
                          <input
                            type="number"
                            aria-label="Edited reps"
                            value={editReps}
                            onChange={(e) => setEditReps(e.target.value)}
                            min="1"
                          />
                          <button type="button" className="wl-inline-btn wl-inline-save" onClick={() => handleSaveSetEdit(i)} disabled={saving}>
                            Save
                          </button>
                          <button type="button" className="wl-inline-btn wl-inline-cancel" onClick={cancelEditingSet} disabled={saving}>
                            Cancel
                          </button>
                        </div>
                        {isDrop && (
                          <div className="wl-edit-drop-stages">
                            {editDropStages.map((stage, stageIndex) => (
                              <div className="wl-inline-add-inputs" key={stageIndex}>
                                <input
                                  type="number"
                                  aria-label={`Edited drop ${stageIndex + 1} weight`}
                                  value={stage.weight}
                                  onChange={(e) => handleEditDropStageChange(stageIndex, 'weight', e.target.value)}
                                  min="0"
                                  step="0.5"
                                />
                                <input
                                  type="number"
                                  aria-label={`Edited drop ${stageIndex + 1} reps`}
                                  value={stage.reps}
                                  onChange={(e) => handleEditDropStageChange(stageIndex, 'reps', e.target.value)}
                                  min="1"
                                />
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                    <div className="wl-row-main-line">
                      <span className="wl-row-num">{i + 1}</span>
                      <button
                        type="button"
                        className={`wl-row-type-badge ${isDrop ? 'is-drop' : 'is-normal'}`}
                        onClick={() => handleToggleDropSet(i)}
                        title="Click to toggle Normal / Drop Set"
                        disabled={saving}
                      >
                        {isDrop ? 'DROP' : 'Normal'}
                      </button>
                      <span className="wl-row-weight">
                        {formatWeight(set.weight)} <small className="wl-unit">{weightUnit}</small>
                      </span>
                      <span className="wl-row-reps">
                        {set.reps} <small className="wl-unit">reps</small>
                      </span>
                      <button
                        className="wl-row-edit"
                        onClick={() => startEditingSet(i)}
                        title="Edit set"
                        disabled={saving}
                      >
                        Edit
                      </button>
                      <button
                        className="wl-row-del"
                        onClick={() => handleRemoveSet(i)}
                        title="Remove set"
                        disabled={saving}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                      </button>
                    </div>
                    )}

                    {/* Breakdown of all weights/reps trained in this drop set */}
                    {isDrop && dropsList && (
                      <div className="wl-drop-chain-container">
                        <div className="wl-drop-chain">
                          {dropsList.map((drop, dIdx) => (
                            <div key={dIdx} className="wl-chain-stage">
                              {dIdx > 0 && <span className="wl-chain-arrow">➔</span>}
                              <div className="wl-chain-pill">
                                <span className="wl-chain-label">
                                  {dIdx === 0 ? '1st' : `Drop ${dIdx}`}
                                </span>
                                <span className="wl-chain-values">
                                  <strong>{formatWeight(drop.weight)} {weightUnit}</strong> × {drop.reps}
                                </span>
                                {dropsList.length > 1 && (
                                  <button
                                    type="button"
                                    className="wl-chain-item-del"
                                    onClick={() => handleRemoveDropFromSet(i, dIdx)}
                                    title="Remove this drop"
                                    disabled={saving}
                                  >
                                    ✕
                                  </button>
                                )}
                              </div>
                            </div>
                          ))}

                          {addingDropToSetIndex !== i && (
                            <button
                              type="button"
                              className="wl-chain-add-btn"
                              onClick={() => {
                                setAddingDropToSetIndex(i);
                                setInlineDropWeight('');
                                setInlineDropReps('');
                              }}
                              title="Add another weight to this drop set"
                            >
                              + Add drop
                            </button>
                          )}
                        </div>

                        {/* Inline add drop form */}
                        {addingDropToSetIndex === i && (
                          <div className="wl-inline-add-box">
                            <span className="wl-inline-add-title">Add drop to Set {i + 1}:</span>
                            <div className="wl-inline-add-inputs">
                              <input
                                type="number"
                                placeholder={`Weight (${weightUnit})`}
                                value={inlineDropWeight}
                                onChange={(e) => setInlineDropWeight(e.target.value)}
                                min="0"
                                step="0.5"
                                autoFocus
                              />
                              <input
                                type="number"
                                placeholder="Reps"
                                value={inlineDropReps}
                                onChange={(e) => setInlineDropReps(e.target.value)}
                                min="1"
                              />
                              <button
                                type="button"
                                className="wl-inline-btn wl-inline-save"
                                onClick={() => handleSaveInlineDrop(i)}
                                disabled={!inlineDropWeight || !inlineDropReps || saving}
                              >
                                Save
                              </button>
                              <button
                                type="button"
                                className="wl-inline-btn wl-inline-cancel"
                                onClick={() => {
                                  setAddingDropToSetIndex(null);
                                  setInlineDropWeight('');
                                  setInlineDropReps('');
                                }}
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {!draftLoaded && <p role="status">Loading unfinished set...</p>}
          {closing && <p role="status">Saving unfinished set...</p>}
          {draftLoaded && <form className="wl-form" onSubmit={handleAddSet}>
            <div className="wl-type-toggle">
              <button
                type="button"
                className={`wl-type-btn ${!isDropSet ? 'active' : ''}`}
                onClick={() => setIsDropSet(false)}
              >
                Normal Set
              </button>
              <button
                type="button"
                className={`wl-type-btn wl-type-drop ${isDropSet ? 'active' : ''}`}
                onClick={() => setIsDropSet(true)}
              >
                Drop Set
              </button>
            </div>
            <div className="wl-field">
              <label>Unit</label>
              <select
                value={weightUnit}
                onChange={(e) => handleWeightUnitChange(e.target.value)}
                disabled={saving}
              >
                <option value="kg">kg</option>
                <option value="lbs">lbs</option>
              </select>
            </div>

            {isDropSet ? (
              /* Drop Set multi-stage builder */
              <div className="wl-drop-builder">
                <div className="wl-drop-builder-header">
                  <div className="wl-drop-builder-title">
                    <span>Drop Set</span>
                  </div>
                  <span className="wl-drop-builder-sub">No rest between drops</span>
                </div>

                <div className="wl-drop-stages-list">
                  {dropStages.map((stage, sIdx) => (
                    <div key={sIdx} className="wl-drop-stage-row">
                      <span className="wl-stage-badge">
                        {sIdx === 0 ? '1st (Initial)' : `Drop ${sIdx}`}
                      </span>
                      <div className="wl-field">
                        <label>Weight ({weightUnit})</label>
                        <input
                          type="number"
                          value={stage.weight}
                          onChange={(e) => handleStageChange(sIdx, 'weight', e.target.value)}
                          placeholder="0"
                          min="0"
                          step="0.5"
                          autoFocus={sIdx === 0}
                        />
                      </div>
                      <div className="wl-field">
                        <label>Reps</label>
                        <input
                          type="number"
                          value={stage.reps}
                          onChange={(e) => handleStageChange(sIdx, 'reps', e.target.value)}
                          placeholder="0"
                          min="1"
                        />
                      </div>
                      {dropStages.length > 1 && (
                        <button
                          type="button"
                          className="wl-stage-remove"
                          onClick={() => handleRemoveDropStage(sIdx)}
                          title="Remove drop"
                        >
                          ✕
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <button
                  type="button"
                  className="wl-add-more-drop-btn"
                  onClick={handleAddDropStage}
                >
                  <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
                  Add more in this drop set
                </button>
              </div>
            ) : (
              /* Normal set inputs */
              <div className="wl-inputs-row">
                <div className="wl-field">
                  <label>Weight ({weightUnit})</label>
                  <input
                    type="number"
                    value={weight}
                    onChange={(e) => setWeight(e.target.value)}
                    placeholder="0"
                    min="0"
                    step="0.5"
                    autoFocus
                  />
                </div>
                <div className="wl-field">
                  <label>Reps</label>
                  <input
                    type="number"
                    value={reps}
                    onChange={(e) => setReps(e.target.value)}
                    placeholder="0"
                    min="1"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              className={`wl-submit ${isDropSet ? 'wl-submit-drop' : ''}`}
              disabled={
                saving ||
                (isDropSet ? validDropCount === 0 : !weight || !reps)
              }
            >
              {saving
                ? '...'
                : isDropSet
                ? 'Add Drop Set'
                : 'Add Set'}
            </button>
          </form>}
        </div>
      </div>
    </div>
  );
}
