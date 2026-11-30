import { Injectable } from '@angular/core';
import type { LessonState } from './lesson.model';

/** Leva a aula gerada para o editor (só em memória). */
@Injectable({ providedIn: 'root' })
export class LessonHandoff {
  lesson: LessonState | null = null;
}
