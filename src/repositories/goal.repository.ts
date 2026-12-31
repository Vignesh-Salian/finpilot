import { Goal, GoalAssetLink, GoalLifecycleState, GoalPriority, GoalType } from '../domain/types';
import { NotFoundError, ValidationError } from '../domain/errors';

export interface CreateGoalRepoData {
  name: string;
  goalType: GoalType;
  targetAmountPaise: number;
  manualAllocatedPaise: number;
  plannedMonthlyContributionPaise: number;
  targetDate: string;
  priority: GoalPriority;
  lifecycleState?: GoalLifecycleState;
  linkedAssets: GoalAssetLink[];
  notes?: string;
}

export interface UpdateGoalRepoData {
  name?: string;
  goalType?: GoalType;
  targetAmountPaise?: number;
  manualAllocatedPaise?: number;
  plannedMonthlyContributionPaise?: number;
  targetDate?: string;
  priority?: GoalPriority;
  lifecycleState?: GoalLifecycleState;
  linkedAssets?: GoalAssetLink[];
  notes?: string | null;
}

export interface IGoalRepository {
  create(data: CreateGoalRepoData): Goal;
  findById(id: string): Goal | undefined;
  findAll(): Goal[];
  update(id: string, updates: UpdateGoalRepoData): Goal;
  delete(id: string): boolean;
  clear(): void;
}

function cloneLinks(links: GoalAssetLink[]): GoalAssetLink[] {
  return links.map(l => ({
    kind: l.kind,
    assetId: l.assetId,
    allocationBps: l.allocationBps ?? 10000
  }));
}

function cloneGoal(g: Goal): Goal {
  return {
    ...g,
    linkedAssets: cloneLinks(g.linkedAssets)
  };
}

export class InMemoryGoalRepository implements IGoalRepository {
  private readonly goals = new Map<string, Goal>();
  private idCounter = 1;

  create(data: CreateGoalRepoData): Goal {
    if (!data.name || data.name.trim() === '') {
      throw new ValidationError('Goal name is required.');
    }
    if (!Number.isInteger(data.targetAmountPaise) || data.targetAmountPaise <= 0) {
      throw new ValidationError('targetAmountPaise must be a positive integer in paise.');
    }
    if (!Number.isInteger(data.manualAllocatedPaise) || data.manualAllocatedPaise < 0) {
      throw new ValidationError('manualAllocatedPaise must be a non-negative integer in paise.');
    }
    if (!Number.isInteger(data.plannedMonthlyContributionPaise) || data.plannedMonthlyContributionPaise < 0) {
      throw new ValidationError('plannedMonthlyContributionPaise must be a non-negative integer in paise.');
    }

    const now = new Date().toISOString();
    const id = `goal_${this.idCounter++}`;
    const goal: Goal = {
      id,
      name: data.name.trim(),
      goalType: data.goalType,
      targetAmountPaise: data.targetAmountPaise,
      manualAllocatedPaise: data.manualAllocatedPaise,
      plannedMonthlyContributionPaise: data.plannedMonthlyContributionPaise,
      targetDate: data.targetDate,
      priority: data.priority,
      lifecycleState: data.lifecycleState || 'ACTIVE',
      linkedAssets: cloneLinks(data.linkedAssets || []),
      notes: data.notes && data.notes.trim() ? data.notes.trim() : undefined,
      createdAt: now,
      updatedAt: now
    };

    this.goals.set(id, goal);
    return cloneGoal(goal);
  }

  findById(id: string): Goal | undefined {
    const goal = this.goals.get(id);
    return goal ? cloneGoal(goal) : undefined;
  }

  findAll(): Goal[] {
    return Array.from(this.goals.values()).map(cloneGoal);
  }

  update(id: string, updates: UpdateGoalRepoData): Goal {
    const existing = this.goals.get(id);
    if (!existing) {
      throw new NotFoundError(`Goal not found: ${id}`);
    }

    const next: Goal = cloneGoal(existing);

    if (updates.name !== undefined) {
      if (!updates.name || updates.name.trim() === '') {
        throw new ValidationError('Goal name cannot be empty.');
      }
      next.name = updates.name.trim();
    }
    if (updates.goalType !== undefined) {
      next.goalType = updates.goalType;
    }
    if (updates.targetAmountPaise !== undefined) {
      if (!Number.isInteger(updates.targetAmountPaise) || updates.targetAmountPaise <= 0) {
        throw new ValidationError('targetAmountPaise must be a positive integer in paise.');
      }
      next.targetAmountPaise = updates.targetAmountPaise;
    }
    if (updates.manualAllocatedPaise !== undefined) {
      if (!Number.isInteger(updates.manualAllocatedPaise) || updates.manualAllocatedPaise < 0) {
        throw new ValidationError('manualAllocatedPaise must be a non-negative integer in paise.');
      }
      next.manualAllocatedPaise = updates.manualAllocatedPaise;
    }
    if (updates.plannedMonthlyContributionPaise !== undefined) {
      if (
        !Number.isInteger(updates.plannedMonthlyContributionPaise) ||
        updates.plannedMonthlyContributionPaise < 0
      ) {
        throw new ValidationError('plannedMonthlyContributionPaise must be a non-negative integer in paise.');
      }
      next.plannedMonthlyContributionPaise = updates.plannedMonthlyContributionPaise;
    }
    if (updates.targetDate !== undefined) {
      next.targetDate = updates.targetDate;
    }
    if (updates.priority !== undefined) {
      next.priority = updates.priority;
    }
    if (updates.lifecycleState !== undefined) {
      next.lifecycleState = updates.lifecycleState;
    }
    if (updates.linkedAssets !== undefined) {
      next.linkedAssets = cloneLinks(updates.linkedAssets);
    }
    if (updates.notes !== undefined) {
      next.notes = updates.notes && updates.notes.trim() ? updates.notes.trim() : undefined;
    }

    next.updatedAt = new Date().toISOString();
    this.goals.set(id, next);
    return cloneGoal(next);
  }

  delete(id: string): boolean {
    return this.goals.delete(id);
  }

  clear(): void {
    this.goals.clear();
    this.idCounter = 1;
  }
}
