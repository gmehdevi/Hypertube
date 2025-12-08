<template>
  <v-card max-width="480" class="mx-auto my-8" elevation="3">
    <v-card-title class="justify-center">{{ t('common.login') }}</v-card-title>
    <v-card-text>
      <v-form @submit.prevent="submit">
        <v-text-field
          v-model="usernameOrEmail"
          :label="t('auth.usernameOrEmail')"
          prepend-inner-icon="mdi-account"
        />
        <v-text-field
          v-model="password"
          :label="t('common.password')"
          type="password"
          prepend-inner-icon="mdi-lock"
        />
        <div class="d-flex justify-space-between align-center">
          <v-checkbox v-model="rememberMe" :label="t('auth.rememberMe')" hide-details />
          <v-btn variant="text" :to="{ path: '/forgot-password' }">{{ t('auth.forgotPassword') }}</v-btn>
        </div>
        <v-btn color="primary" class="mt-4" block :disabled="!canSubmit || loading" type="submit">
          <v-progress-circular v-if="loading" indeterminate size="20" class="me-2" />
          {{ t('common.login') }}
        </v-btn>
      </v-form>
      <v-alert v-if="error" type="error" variant="tonal" density="comfortable" class="mt-3">
        {{ error }}
      </v-alert>
    </v-card-text>
    <v-divider />
    <v-card-text>
      <div class="text-caption mb-2">{{ t('auth.orContinueWith') }}</div>
      <div class="d-flex flex-column ga-2 mt-2">
        <v-btn
          variant="outlined"
          block
          color="primary"
          prepend-icon="mdi-numeric-42"
          :href="`${api.defaults.baseURL}/auth/42`"
        >
          42 OAuth
        </v-btn>
        <v-btn
          variant="outlined"
          block
          color="secondary"
          prepend-icon="mdi-google"
          :href="`${api.defaults.baseURL}/auth/google`"
        >
          Google
        </v-btn>
        <v-btn
          variant="outlined"
          block
          prepend-icon="mdi-github"
          :href="`${api.defaults.baseURL}/auth/github`"
        >
          GitHub
        </v-btn>
      </div>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { useAuth } from '../composables/useAuth';
import { useApi } from '../composables/useApi';

const { t } = useI18n();
const router = useRouter();
const { login, loading, error } = useAuth();
const { api } = useApi();
const usernameOrEmail = ref('');
const password = ref('');
const rememberMe = ref(true);

const canSubmit = computed(() => usernameOrEmail.value.length > 2 && password.value.length >= 8);

const submit = () => {
  login({ usernameOrEmail: usernameOrEmail.value, password: password.value, rememberMe: rememberMe.value }).then(
    (ok) => {
      if (ok) {
        const redirect = router.currentRoute.value.query.redirect as string | undefined;
        router.push(redirect || '/library');
      }
    },
  );
};
</script>
