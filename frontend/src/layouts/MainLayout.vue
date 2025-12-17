<template>
  <v-layout class="d-flex flex-column min-h-screen">
    <v-app-bar color="primary" flat>
      <v-toolbar-title class="d-flex align-center">
        <RouterLink
          :to="{ name: 'home' }"
          class="text-white text-decoration-none d-flex align-center"
        >
          <v-icon
            v-if="!mdAndUp"
            icon="mdi-home"
            class="me-1"
          />
          <span v-else class="font-weight-bold">Hypertube</span>
        </RouterLink>
      </v-toolbar-title>

      <v-btn
        v-if="isAuthenticated && !mdAndUp"
        icon
        variant="text"
        density="compact"
        @click="logout"
        class="ms-1"
      >
        <v-icon icon="mdi-logout" />
      </v-btn>

      <v-spacer />

      <template v-if="mdAndUp">
        <v-btn
          v-for="item in primaryNavItems"
          :key="item.path"
          variant="text"
          :to="{ path: item.path }"
        >
          {{ t(item.labelKey) }}
        </v-btn>
        <v-divider vertical class="mx-4" />
        <v-btn
          v-if="isAuthenticated"
          variant="outlined"
          @click="logout"
        >
          {{ t('common.logout') }}
        </v-btn>
        <template v-else>
          <v-btn variant="text" :to="{ path: '/register' }">
            {{ t('common.register') }}
          </v-btn>
          <v-btn variant="text" :to="{ path: '/login' }">
            {{ t('common.login') }}
          </v-btn>
        </template>
      </template>

      <template v-else>
        <v-menu location="bottom end">
          <template #activator="{ props }">
            <v-app-bar-nav-icon v-bind="props" />
          </template>
          <v-list>
            <v-list-item
              v-for="item in primaryNavItems"
              :key="item.path"
              :to="{ path: item.path }"
              :title="t(item.labelKey)"
            />
            <v-list-item
              v-if="!isAuthenticated"
              :to="{ path: '/login' }"
            >
              <v-list-item-title>
                {{ t('common.login') }}
              </v-list-item-title>
            </v-list-item>
            <v-list-item
              v-if="!isAuthenticated"
              :to="{ path: '/register' }"
            >
              <v-list-item-title>
                {{ t('common.register') }}
              </v-list-item-title>
            </v-list-item>
          </v-list>
        </v-menu>
      </template>

      <LanguageSwitcher class="ms-2" />
      <ThemeToggle class="ms-2" />
    </v-app-bar>

    <v-main class="flex-grow-1">
      <v-container class="py-6">
        <slot />
      </v-container>
    </v-main>
  </v-layout>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import ThemeToggle from '../components/ThemeToggle.vue';
import LanguageSwitcher from '../components/LanguageSwitcher.vue';
import { useAuth } from '../composables/useAuth';
import { useI18n } from 'vue-i18n';
import { useDisplay } from 'vuetify';

const { isAuthenticated, logout } = useAuth();
const { t } = useI18n();
const { mdAndUp } = useDisplay();

const navItems = [
  { path: '/library', labelKey: 'common.library', requiresAuth: true },
  { path: '/profile', labelKey: 'common.profile', requiresAuth: true },
  { path: '/activity', labelKey: 'activity.title', requiresAuth: false },
];

const primaryNavItems = computed(() =>
  navItems.filter((item) => !item.requiresAuth || isAuthenticated.value),
);
</script>
