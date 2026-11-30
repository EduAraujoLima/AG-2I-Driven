import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../core/auth.service';

type Health = { ok: boolean; llm: 'ready' | 'missing-key' | 'fake'; model: string | null };

@Component({
  selector: 'poc-login',
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <main class="login">
      <h1>POC AG-UI · aulas</h1>
      <p class="muted">Estudo do protocolo AG-UI para o Dasher Frame.</p>
      <form (ngSubmit)="enter()">
        <label for="pw">Senha de acesso</label>
        <input id="pw" name="pw" type="password" autocomplete="current-password" [(ngModel)]="pw" required autofocus />
        <button type="submit" class="primary" [disabled]="!pw">Entrar</button>
      </form>
      <p class="status" [class.warn]="health()?.llm === 'missing-key'">
        @switch (health()?.llm) {
          @case ('ready') { Claude pronto ({{ health()?.model }}). }
          @case ('fake') { Modo demonstração: respostas fixas, sem Claude. }
          @case ('missing-key') { A chave do Claude ainda não foi cadastrada no servidor. }
          @default { Verificando o servidor… }
        }
      </p>
    </main>
  `,
  styles: `
    .login { max-width: 360px; margin: 12vh auto; padding: 0 16px; }
    h1 { font-size: 22px; margin: 0 0 4px; }
    form { display: grid; gap: 8px; margin: 24px 0 12px; }
    .status { font-size: 13px; color: var(--muted); }
    .status.warn { color: var(--warn); }
  `,
})
export class LoginPage {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  pw = '';
  readonly health = signal<Health | null>(null);

  constructor() {
    fetch('/api/health')
      .then((r) => r.json())
      .then((h: Health) => this.health.set(h))
      .catch(() => undefined);
  }

  enter(): void {
    if (!this.pw) return;
    this.auth.set(this.pw);
    void this.router.navigateByUrl('/gerar');
  }
}
