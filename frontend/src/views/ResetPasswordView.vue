<template>
  <v-card max-width="480" class="mx-auto my-8" elevation="3">
    <v-card-title class="justify-center">{{ t('auth.resetPassword') }}</v-card-title>
    <v-card-text>
      <v-form>
        <v-text-field v-model="token" label="Token" prepend-inner-icon="mdi-key" />
        <v-text-field
          v-model="newPassword"
          :label="t('auth.newPassword')"
          type="password"
        />
        <v-btn color="primary" class="mt-4" block :disabled="newPassword.length < 8 || loading" @click="submit">
          {{ t('auth.resetPasswordCta') }}
        </v-btn>
        <v-alert v-if="message" type="success" class="mt-3" density="comfortable" variant="tonal">
          {{ message }}
        </v-alert>
        <v-alert v-if="error" type="error" class="mt-3" density="comfortable" variant="tonal">
          {{ error }}
        </v-alert>
      </v-form>
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import { ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useRoute, useRouter } from 'vue-router';
import { useApi } from '../composables/useApi';

const { t } = useI18n();
const route = useRoute();
const router = useRouter();
const token = ref((route.query.token as string) || '');
const newPassword = ref('');
const message = ref('');
const error = ref('');
const { request, loading } = useApi();

const submit = async () => {
  message.value = '';
  error.value = '';
  const res = await request('post', '/auth/reset-password', {
    data: { token: token.value, newPassword: newPassword.value },
  });
  if (res) {
    message.value = t('auth.passwordUpdated');
    setTimeout(() => router.push('/login'), 1000);
  } else {
    error.value = t('auth.invalidOrExpiredToken');
  }
};
</script>
