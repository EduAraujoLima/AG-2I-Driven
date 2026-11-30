import { inject } from '@angular/core';
import { Router, type CanActivateFn, type Routes } from '@angular/router';
import { AuthService } from './core/auth.service';

const needsPassword: CanActivateFn = () => (inject(AuthService).password() ? true : inject(Router).parseUrl('/entrar'));

export const routes: Routes = [
  { path: 'entrar', loadComponent: () => import('./login/login.page').then((m) => m.LoginPage) },
  { path: 'gerar', canActivate: [needsPassword], loadComponent: () => import('./generate/generate.page').then((m) => m.GeneratePage) },
  { path: 'editor', canActivate: [needsPassword], loadComponent: () => import('./editor/editor.page').then((m) => m.EditorPage) },
  { path: '', pathMatch: 'full', redirectTo: 'gerar' },
  { path: '**', redirectTo: 'gerar' },
];
