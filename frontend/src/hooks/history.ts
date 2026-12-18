import { SerializedFabricObject } from '../types/protocol';

export type HistoryEntry =
  | { type: 'create'; shapes: SerializedFabricObject[] }
  | { type: 'delete'; shapes: SerializedFabricObject[] }
  | {
      type: 'modify';
      before: SerializedFabricObject[];
      after: SerializedFabricObject[];
    };

export interface HistoryStatus {
  canUndo: boolean;
  canRedo: boolean;
}

const DEFAULT_MAX_HISTORY = 80;

export class LocalHistoryStack {
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private readonly maxSize: number;

  constructor(maxSize = DEFAULT_MAX_HISTORY) {
    this.maxSize = maxSize;
  }

  push(entry: HistoryEntry): void {
    this.undoStack.push(entry);
    if (this.undoStack.length > this.maxSize) {
      this.undoStack.shift();
    }
    this.redoStack = [];
  }

  updateLatestCreate(shape: SerializedFabricObject): boolean {
    const latest = this.undoStack[this.undoStack.length - 1];
    if (
      latest &&
      latest.type === 'create' &&
      latest.shapes.length === 1 &&
      latest.shapes[0].id === shape.id
    ) {
      latest.shapes = [shape];
      return true;
    }
    return false;
  }

  replaceLatestCreate(oldId: string, newShape: SerializedFabricObject): boolean {
    const latest = this.undoStack[this.undoStack.length - 1];
    if (
      latest &&
      latest.type === 'create' &&
      latest.shapes.length === 1 &&
      latest.shapes[0].id === oldId
    ) {
      latest.shapes = [newShape];
      return true;
    }
    return false;
  }

  popUndo(): HistoryEntry | undefined {
    const entry = this.undoStack.pop();
    if (entry) {
      this.redoStack.push(entry);
    }
    return entry;
  }

  popRedo(): HistoryEntry | undefined {
    const entry = this.redoStack.pop();
    if (entry) {
      this.undoStack.push(entry);
    }
    return entry;
  }

  clear(): void {
    this.undoStack = [];
    this.redoStack = [];
  }

  getStatus(): HistoryStatus {
    return {
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
    };
  }
}
