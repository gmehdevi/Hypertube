<template>
  <v-card max-width="640" class="mx-auto my-8" elevation="3">
    <v-card-title class="justify-center">{{ t('common.register') }}</v-card-title>
    <v-card-text>
      <v-form @submit.prevent="submit">
        <v-row>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="username"
              :label="t('common.username')"
              prepend-inner-icon="mdi-account"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="email"
              :label="t('common.email')"
              prepend-inner-icon="mdi-email"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field v-model="firstName" :label="t('common.firstName')" />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field v-model="lastName" :label="t('common.lastName')" />
          </v-col>
          <v-col cols="12" md="6">
            <v-text-field
              v-model="password"
              :label="t('common.password')"
              type="password"
            />
          </v-col>
          <v-col cols="12" md="6">
            <v-select
              v-model="preferredLanguage"
              :items="languageOptions"
              :label="t('common.preferredLanguage')"
            />
          </v-col>
        </v-row>
        <v-btn color="primary" class="mt-4" block :disabled="!canSubmit || loading" type="submit">
          <v-progress-circular v-if="loading" indeterminate size="20" class="me-2" />
          {{ t('common.createAccount') }}
        </v-btn>
      </v-form>
      <v-alert v-if="error" type="error" variant="tonal" density="comfortable" class="mt-3">
        {{ error }}
      </v-alert>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useAuth } from '../composables/useAuth';

const { t } = useI18n();
const router = useRouter();
const route = useRoute();
const { register, loading, error } = useAuth();
const username = ref('');
const email = ref('');
const firstName = ref('');
const lastName = ref('');
const password = ref('');
const preferredLanguage = ref('en');
const languageOptions = [
  { title: 'English', value: 'en' },
  { title: 'Français', value: 'fr' },
];

const canSubmit = computed(
  () => username.value.length > 2 && email.value.includes('@') && password.value.length >= 8,
);

const submit = async () => {
  const ok = await register({
    username: username.value,
    email: email.value,
    password: password.value,
    firstName: firstName.value,
    lastName: lastName.value,
    preferredLanguage: preferredLanguage.value || 'en',
  });
  if (ok) {
    const redirect = (route.query.redirect as string) || '/library';
    router.push(redirect);
  }
};
</script>
