import { createRouter, createWebHistory } from 'vue-router';
import HomeView from '../views/HomeView.vue';
import LoginView from '../views/LoginView.vue';
import RegisterView from '../views/RegisterView.vue';
import LibraryView from '../views/LibraryView.vue';
import MovieView from '../views/MovieView.vue';
import ProfileView from '../views/ProfileView.vue';
import UserProfileView from '../views/UserProfileView.vue';
import ForgotPasswordView from '../views/ForgotPasswordView.vue';
import ResetPasswordView from '../views/ResetPasswordView.vue';
import OAuthCallbackView from '../views/OAuthCallbackView.vue';
import ActivityView from '../views/ActivityView.vue';
import { user, authToken, ensureSession } from '../composables/useAuth';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    { path: '/login', name: 'login', component: LoginView, meta: { guestOnly: true } },
    { path: '/register', name: 'register', component: RegisterView, meta: { guestOnly: true } },
    { path: '/forgot-password', name: 'forgot-password', component: ForgotPasswordView, meta: { guestOnly: true } },
    { path: '/reset-password', name: 'reset-password', component: ResetPasswordView, meta: { guestOnly: true } },
    { path: '/library', name: 'library', component: LibraryView, meta: { requiresAuth: true } },
    { path: '/movies/:id', name: 'movie', component: MovieView, meta: { requiresAuth: true } },
    { path: '/profile', name: 'profile', component: ProfileView, meta: { requiresAuth: true } },
    { path: '/users/:id', name: 'user-profile', component: UserProfileView, props: true, meta: { requiresAuth: true } },
    { path: '/activity', name: 'activity', component: ActivityView },
    { path: '/oauth/callback', name: 'oauth-callback', component: OAuthCallbackView },
  ],
  scrollBehavior() {
    return { top: 0 };
  },
});

const publicRoutes = new Set(['login', 'register', 'forgot-password', 'reset-password', 'oauth-callback', 'home', 'activity']);

router.beforeEach(async (to, _from, next) => {
  const requiresAuth = Boolean(to.meta?.requiresAuth);
  const isPublic = publicRoutes.has((to.name as string) || '');
  const isGuestOnly = Boolean(to.meta?.guestOnly);

  if (authToken.value && !user.value) {
    await ensureSession();
  }

  if (requiresAuth) {
    const verifiedUser = await ensureSession();
    if (!verifiedUser) {
      next({ name: 'login', query: { redirect: to.fullPath } });
      return;
    }
  }

  if (isGuestOnly && user.value && authToken.value) {
    next({ name: 'library' });
    return;
  }

  next();
});
