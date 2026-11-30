import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { AuthService } from './core/auth.service';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (auth.password()) {
      <nav class="top">
        <span class="brand">AG-UI · aulas</span>
        <a routerLink="/gerar" routerLinkActive="active">Gerar aula</a>
        <a routerLink="/editor" routerLinkActive="active">Editor + copiloto</a>
        <span class="spacer"></span>
        <button type="button" class="link" (click)="logout()">Sair</button>
      </nav>
    }
    <router-outlet />
  `,
  styles: `
    .top { display: flex; align-items: center; gap: 16px; padding: 0 16px; height: 48px; border-bottom: 1px solid var(--line); background: var(--surface); position: sticky; top: 0; z-index: 2; }
    .brand { font-weight: 700; }
    .top a { color: var(--muted); text-decoration: none; padding: 14px 0; border-bottom: 2px solid transparent; }
    .top a.active { color: var(--fg); border-bottom-color: var(--accent); }
    .spacer { flex: 1; }
    @media (max-width: 560px) { .brand { display: none; } .top { gap: 12px; } }
  `,
})
export class App {
  readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  logout(): void {
    this.auth.clear();
    void this.router.navigateByUrl('/entrar');
  }
}
