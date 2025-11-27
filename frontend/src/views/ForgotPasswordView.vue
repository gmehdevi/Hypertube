<template>
  <v-card max-width="480" class="mx-auto my-8" elevation="3">
    <v-card-title class="justify-center">{{ t('auth.forgotPassword') }}</v-card-title>
    <v-card-text>
      <v-form>
        <v-text-field v-model="email" label="Email" prepend-inner-icon="mdi-email" />
        <v-btn color="primary" class="mt-4" block :disabled="!email.includes('@') || loading" @click="submit">
          Send reset link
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
import { useApi } from '../composables/useApi';

const { t } = useI18n();
const email = ref('');
const message = ref('');
const error = ref('');
const { request, loading } = useApi();

const submit = async () => {
  message.value = '';
  error.value = '';
  const res = await request('post', '/auth/forgot-password', { data: { email: email.value } });
  if (res !== null) {
    message.value = 'If an account exists, a reset link was sent.';
  } else {
    error.value = 'Unable to send reset link';
  }
};
</script>
