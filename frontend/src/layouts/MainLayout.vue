<template>
  <v-layout>
    <v-app-bar color="primary" flat>
    <v-toolbar-title class="d-flex align-center ga-2">
      <RouterLink to="/library" class="text-white text-decoration-none">
        <span class="font-weight-bold">Hypertube</span>
      </RouterLink>
    </v-toolbar-title>
    <v-spacer />
    <v-btn variant="text" :to="{ path: '/library' }">{{ t('common.library') }}</v-btn>
    <v-btn v-if="isAuthenticated" variant="text" :to="{ path: '/profile' }">{{ t('common.profile') }}</v-btn>
    <v-btn v-else variant="text" :to="{ path: '/register' }">{{ t('common.register') }}</v-btn>
    <v-divider vertical class="mx-4" />
    <v-btn v-if="isAuthenticated" variant="outlined" @click="logout">{{ t('common.logout') }}</v-btn>
    <v-btn v-else variant="text" :to="{ path: '/login' }">{{ t('common.login') }}</v-btn>
    <LanguageSwitcher class="ms-2" />
    <ThemeToggle class="ms-2" />
  </v-app-bar>

    <v-main>
      <v-container class="py-6">
        <slot />
      </v-container>
    </v-main>

    <v-footer app class="justify-center">
      <span class="text-caption">Hypertube · Vue + Vuetify · WIP scaffold</span>
    </v-footer>
  </v-layout>
</template>

<script setup lang="ts">
import ThemeToggle from '../components/ThemeToggle.vue';
import LanguageSwitcher from '../components/LanguageSwitcher.vue';
import { useAuth } from '../composables/useAuth';
import { useI18n } from 'vue-i18n';

const { isAuthenticated, logout } = useAuth();
const { t } = useI18n();
</script>
