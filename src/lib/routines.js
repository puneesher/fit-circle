import { getExerciseStorage, getRoutineStorage } from "@/lib/storage";

export async function getRoutineWithExercises(id, userId) {
  const routineStorage = getRoutineStorage();
  const exerciseStorage = getExerciseStorage();

  const [routines, exercises] = await Promise.all([
    userId ? routineStorage.readByUser(userId) : routineStorage.readAll(),
    exerciseStorage.readAll(),
  ]);

  const routine = routines.find((entry) => String(entry._id) === String(id));
  if (!routine) return null;

  const exerciseById = Object.fromEntries(
    exercises.map((exercise) => [exercise._id, exercise]),
  );

  return {
    ...routine,
    Items: routine.Items.map((item) => ({
      ...item,
      Exercise: exerciseById[item.exerciseId] ?? null,
    })),
  };
}

export async function getNextRoutine(currentId, userId) {
  const routineStorage = getRoutineStorage();
  const routines = userId
    ? await routineStorage.readByUser(userId)
    : await routineStorage.readAll();
  const index = routines.findIndex((entry) => String(entry._id) === String(currentId));

  if (index === -1 || routines.length < 2) return null;

  return routines[(index + 1) % routines.length];
}

/**
 * Build a URL-friendly routine id from its name ("Pierna y glúteos" ->
 * "pierna-y-gluteos"). Appends -2, -3... if the id is already taken. Ids are
 * unique across all users because routines are looked up by id alone.
 */
export function slugifyRoutineId(name, takenIds) {
  const base =
    String(name ?? "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || String(Date.now());

  const taken = new Set(takenIds.map(String));
  if (!taken.has(base)) return base;

  let n = 2;
  while (taken.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}
