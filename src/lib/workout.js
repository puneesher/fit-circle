import {
  getExerciseStorage,
  getHistoryStorage,
  getRoutineStorage,
  getUserStorage,
} from "@/lib/storage";
import {
  getLatestQueuedWeight,
  resolveAssistedWeight,
  bodyweightForUnit,
  barWeightForExercise,
} from "@/lib/exercise-weight";
import { latestWeight } from "@/lib/profile";
import { getRoutineWithExercises } from "@/lib/routines";

function sessionId(date, routineId) {
  return `${date}-${routineId}-${Date.now()}`;
}

function todayDate() {
  return new Date().toISOString().slice(0, 10);
}

export async function getActiveSessions(userId) {
  const history = userId
    ? await getHistoryStorage().readByUser(userId)
    : await getHistoryStorage().readAll();
  return history.filter((entry) => entry.status === "active");
}

export async function getActiveSession(userId) {
  const actives = await getActiveSessions(userId);
  if (actives.length === 0) return null;

  return actives.sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  )[0];
}

export async function getWorkoutHomeData(userId) {
  const [routines, userHistory] = await Promise.all([
    userId ? getRoutineStorage().readByUser(userId) : getRoutineStorage().readAll(),
    userId ? getHistoryStorage().readByUser(userId) : getHistoryStorage().readAll(),
  ]);

  const activeSessions = userHistory.filter((entry) => entry.status === "active");

  const activeSession = activeSessions.length
    ? activeSessions.sort(
        (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
      )[0]
    : null;

  let activeRoutine = null;
  if (activeSession) {
    activeRoutine = await getRoutineWithExercises(activeSession.routineId);
  }

  return {
    routines,
    activeSessions,
    activeSession,
    activeRoutine,
  };
}

export async function rotateRoutineToEnd(routineId) {
  const storage = getRoutineStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const routines = await storage.readAll();
  const index = routines.findIndex((entry) => String(entry._id) === String(routineId));

  if (index === -1) return routines;

  const [routine] = routines.splice(index, 1);
  routines.push(routine);
  await storage.writeAll(routines);
  return routines;
}

export async function rotateItemToEnd(routineId, exerciseId) {
  const storage = getRoutineStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const routines = await storage.readAll();
  const routine = routines.find((entry) => String(entry._id) === String(routineId));

  if (!routine) return null;

  const index = routine.Items.findIndex((item) => item.exerciseId === exerciseId);
  if (index === -1) return routine;

  const [item] = routine.Items.splice(index, 1);
  routine.Items.push(item);
  await storage.writeAll(routines);
  return routine;
}

export async function startWorkoutDay(routineId, userId) {
  const routine = await getRoutineWithExercises(routineId);
  if (!routine) return null;

  const storage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await storage.readAll();
  const now = new Date().toISOString();
  const date = todayDate();

  // Only cancel active sessions belonging to the same user
  for (const entry of history) {
    if (entry.status === "active" && (entry.userId ?? "im") === userId) {
      entry.status = "completed";
      entry.completedAt = now;
    }
  }

  const session = {
    _id: sessionId(date, routineId),
    date,
    startedAt: now,
    routineId,
    routineName: routine.Name,
    status: "active",
    userId,
    completedItems: [],
    weightQueues: {},
  };

  history.push(session);
  await storage.writeAll(history);
  await rotateRoutineToEnd(routineId);

  return {
    session,
    routine,
  };
}

/**
 * Update a routine item with what was actually done in a workout. When the
 * values differ from what the routine had, the previous values are appended to
 * the item's `History` so changes (e.g. 4x12 @ 60 -> 4x15 @ 70) stay visible.
 */
async function updateRoutineItemFromWorkout(routineId, exerciseId, next) {
  const storage = getRoutineStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const routines = await storage.readAll();
  const routine = routines.find((entry) => String(entry._id) === String(routineId));
  const target = routine?.Items.find((entry) => entry.exerciseId === exerciseId);
  if (!target) return;

  const keys = ["Sets", "Reps", "Weight"];
  const changed = keys.some((k) => next[k] != null && next[k] !== target[k]);
  if (!changed) return;

  const hadValues = keys.some((k) => target[k] != null);
  if (hadValues) {
    const previous = { replacedOn: todayDate() };
    for (const k of [...keys, "Unit"]) {
      if (target[k] != null) previous[k] = target[k];
    }
    target.History = [...(target.History ?? []), previous];
  }

  for (const k of keys) {
    if (next[k] != null) target[k] = next[k];
  }
  if (next.Weight != null && !target.Unit) target.Unit = next.Unit ?? "lb";

  await storage.writeAll(routines);
}

export async function completeExercise(sessionId, exerciseId, userId) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const session = history.find(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (!session || session.status !== "active") return null;

  const routine = await getRoutineWithExercises(session.routineId);
  if (!routine) return null;

  const item = routine.Items.find((entry) => entry.exerciseId === exerciseId);
  if (!item) return null;

  const alreadyDone = session.completedItems.some(
    (entry) => entry.exerciseId === exerciseId,
  );
  if (alreadyDone) return { session, routine };

  // History is routine bookkeeping, not part of a completed-item snapshot.
  const { Exercise, History, ...itemSnapshot } = item;
  const overrides = session.exerciseOverrides?.[exerciseId];
  if (overrides?.Sets != null) itemSnapshot.Sets = overrides.Sets;
  if (overrides?.Reps != null) itemSnapshot.Reps = overrides.Reps;
  const queuedWeight = getLatestQueuedWeight(session, exerciseId);

  // The weight being logged: a queued override wins over the item's own weight.
  const loggedWeight = queuedWeight != null ? queuedWeight : itemSnapshot.Weight;

  // A negative weight means assistance (e.g. assisted chin-ups). Resolve it
  // against the user's most recent bodyweight so we store the effective load.
  let resolvedWeight = loggedWeight;
  if (loggedWeight != null && Number(loggedWeight) < 0) {
    const owner = session.userId ?? userId ?? "im";
    const users = await getUserStorage().readAll();
    const user = users.find((u) => u.username === owner || u._id === owner);
    const bodyweight = bodyweightForUnit(latestWeight(user?.weight), itemSnapshot.Unit);
    resolvedWeight = resolveAssistedWeight(loggedWeight, bodyweight);
  }

  // Bar-based exercises (e.g. bench press) log the plate weight; add the bar's
  // own weight so the stored total reflects what was actually lifted.
  if (resolvedWeight != null) {
    const barWeight = barWeightForExercise(item.Exercise, itemSnapshot.Unit);
    if (barWeight > 0) {
      resolvedWeight = Number(resolvedWeight) + barWeight;
    }
  }

  session.completedItems.push({
    ...itemSnapshot,
    ...(resolvedWeight != null ? { Weight: resolvedWeight } : {}),
    completedAt: new Date().toISOString(),
  });

  const totalItems = routine.Items.length;
  if (session.completedItems.length >= totalItems) {
    session.status = "completed";
    session.completedAt = new Date().toISOString();
  }

  await historyStorage.writeAll(history);

  // Keep the routine in sync with the last workout (plates only, without the
  // bar, since the bar is added again when the set is logged).
  await updateRoutineItemFromWorkout(session.routineId, exerciseId, {
    Sets: itemSnapshot.Sets,
    Reps: itemSnapshot.Reps,
    Weight: loggedWeight != null ? Number(loggedWeight) : undefined,
    Unit: itemSnapshot.Unit ?? session.weightUnits?.[exerciseId],
  });
  await rotateItemToEnd(session.routineId, exerciseId);

  const updatedRoutine = await getRoutineWithExercises(session.routineId);

  return {
    session,
    routine: updatedRoutine,
  };
}

export async function setExerciseWeight(sessionId, exerciseId, weight, userId, sets, reps, unit) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const session = history.find(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (!session || session.status !== "active") return null;

  const routine = await getRoutineWithExercises(session.routineId);
  const item = routine?.Items.find((entry) => entry.exerciseId === exerciseId);

  if (!item) return null;

  // Update weight queue if weight provided
  if (weight != null) {
    if (!session.weightQueues) {
      session.weightQueues = {};
    }
    if (!session.weightQueues[exerciseId]) {
      session.weightQueues[exerciseId] = [];
    }
    session.weightQueues[exerciseId].push(weight);
    if (unit === "kg" || unit === "lb") {
      session.weightUnits = { ...(session.weightUnits ?? {}), [exerciseId]: unit };
    }

    // If the routine has no weight for this exercise yet, save it there too
    // so future workouts start from it.
    if (item.Weight == null) {
      const routineStorage = getRoutineStorage();
      const routines = await routineStorage.readAll();
      const routineDoc = routines.find((r) => String(r._id) === String(session.routineId));
      const target = routineDoc?.Items.find(
        (entry) => entry.exerciseId === exerciseId && entry.Weight == null,
      );
      if (target) {
        target.Weight = weight;
        if (!target.Unit) target.Unit = unit === "kg" ? "kg" : "lb";
        await routineStorage.writeAll(routines);
      }
    }
  }

  // Update sets/reps overrides on the session
  if (sets != null || reps != null) {
    if (!session.exerciseOverrides) {
      session.exerciseOverrides = {};
    }
    if (!session.exerciseOverrides[exerciseId]) {
      session.exerciseOverrides[exerciseId] = {};
    }
    if (sets != null) session.exerciseOverrides[exerciseId].Sets = sets;
    if (reps != null) session.exerciseOverrides[exerciseId].Reps = reps;
  }

  await historyStorage.writeAll(history);

  return { session };
}

export async function editCompletedItem(sessionId, itemIndex, updates, userId) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const session = history.find(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (!session) return null;
  if (itemIndex < 0 || itemIndex >= session.completedItems.length) return null;

  const item = { ...session.completedItems[itemIndex] };

  const get = (cap, low) => updates[cap] !== undefined ? updates[cap] : updates[low];
  const type   = get("Type",   "type");
  const sets   = get("Sets",   "sets");
  const reps   = get("Reps",   "reps");
  const weight = get("Weight", "weight");
  const unit   = get("Unit",   "unit");
  const note   = get("Note",   "note");
  const unilateral = get("Unilateral", "unilateral");

  if (type   !== undefined) item.Type   = type;
  if (sets   !== undefined) item.Sets   = sets   === "" ? undefined : Number(sets);
  if (reps   !== undefined) item.Reps   = reps   === "" ? undefined : Number(reps);
  if (weight !== undefined) item.Weight = weight === "" || weight == null ? undefined : Number(weight);
  if (unit   !== undefined) item.Unit   = unit   || undefined;
  if (note   !== undefined) item.Note   = String(note).trim() || undefined;
  if (unilateral !== undefined) item.Unilateral = Boolean(unilateral) || undefined;

  // Remove undefined keys
  Object.keys(item).forEach((k) => item[k] === undefined && delete item[k]);

  session.completedItems[itemIndex] = item;
  await historyStorage.writeAll(history);

  return { session, updatedItem: item };
}

export async function endWorkout(sessionId, userId) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const session = history.find(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (!session || session.status !== "active") return null;

  session.status = "completed";
  session.completedAt = new Date().toISOString();
  await historyStorage.writeAll(history);

  return session;
}

export async function cancelWorkout(sessionId, userId) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const session = history.find(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (!session || session.status !== "active") return null;

  session.status = "cancelled";
  session.cancelledAt = new Date().toISOString();
  await historyStorage.writeAll(history);

  return session;
}

export async function deleteWorkout(sessionId, userId) {
  const historyStorage = getHistoryStorage();
  // Must use readAll() for writes to avoid overwriting other users' data
  const history = await historyStorage.readAll();
  const index = history.findIndex(
    (entry) => entry._id === sessionId && (userId == null || (entry.userId ?? "im") === userId),
  );

  if (index === -1) return null;

  const session = history[index];
  if (session.status !== "active") return null;

  history.splice(index, 1);
  await historyStorage.writeAll(history);

  return session;
}

export async function getWorkoutHistory(userId) {
  const history = userId
    ? await getHistoryStorage().readByUser(userId)
    : await getHistoryStorage().readAll();
  return history.sort(
    (a, b) => new Date(b.startedAt).getTime() - new Date(a.startedAt).getTime(),
  );
}

export async function getWorkoutSession(id) {
  const history = await getHistoryStorage().readAll();
  const session = history.find((entry) => entry._id === id);

  if (!session) return null;

  const exercises = await getExerciseStorage().readAll();
  const exerciseById = Object.fromEntries(
    exercises.map((exercise) => [exercise._id, exercise]),
  );

  return {
    ...session,
    completedItems: session.completedItems.map((item) => ({
      ...item,
      Exercise: exerciseById[item.exerciseId] ?? null,
    })),
  };
}
