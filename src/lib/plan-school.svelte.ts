/**
 * Plan's link to School mode, in ThoughtCraft: empty.
 *
 * Upstream's Plan (Thought Desk 0.11) also shows assignments pulled in from
 * the Study Hub and filters cards by course. ThoughtCraft has Work mode in
 * place of School mode (no assignments, no courses), so Plan gets this
 * stand-in with the same shape as upstream's planner: no assignments to pull,
 * no courses to filter by, and nothing to update. Plan's own cards work as
 * upstream's do. Keeping upstream's Plan files as they are (only their import
 * points here) keeps later merges of them simple.
 */

import type { Assignment, AssignmentPatch, Course } from './types';

/** Whether Plan shows School mode's parts (Pull assignments, the course filter): never in ThoughtCraft. */
export const SCHOOL_MODE = false;

const NO_ASSIGNMENTS: Assignment[] = [];
const NO_COURSES: Course[] = [];

export const planner = {
  /** Assignments not in the trash: none here. */
  get live(): Assignment[] {
    return NO_ASSIGNMENTS;
  },
  assignmentById: new Map<string, Assignment>(),
  get courses(): Course[] {
    return NO_COURSES;
  },
  courseById: new Map<string, Course>(),
  updateAssignment(_id: string, _patch: Partial<AssignmentPatch>, _opts?: { immediate?: boolean }): void {},
  openAssignment(_id: string): void {},
};
