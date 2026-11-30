import { Injectable, signal } from '@angular/core';

const STORAGE_NAME = 'poc-password';

function read(): string | null {
  try {
    return sessionStorage.getItem(STORAGE_NAME);
  } catch {
    return null;
  }
}

/** A senha de acesso da POC, só nesta aba (sessionStorage). */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly value = signal<string | null>(read());
  readonly password = this.value.asReadonly();

  set(p: string): void {
    this.value.set(p);
    try {
      sessionStorage.setItem(STORAGE_NAME, p);
    } catch {
      /* sem storage: fica só em memória */
    }
  }

  clear(): void {
    this.value.set(null);
    try {
      sessionStorage.removeItem(STORAGE_NAME);
    } catch {
      /* ignore */
    }
  }
}
